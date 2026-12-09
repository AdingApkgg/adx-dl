import { expect, test } from "bun:test";
import { CopyObjectCommand, DeleteObjectCommand, type GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { chartStagingKey, createChartDirectObjects } from "./chart-direct-objects";

const bucket = "adxc-files";
const endpoint = "https://s3.us-west-004.backblazeb2.com";
const id = "c39380ba-1ba5-4256-9c1f-da637ef4e089";
const sha256 = "17".repeat(32);
const digest = Buffer.from(sha256, "hex").toString("base64");
const object = { key: chartStagingKey(id, sha256), sha256, size: 9 };
const staged = { ...object, versionId: "4_verified-stage" };
const stageMetadata = {
  VersionId: staged.versionId, ChecksumSHA256: digest, ChecksumType: "FULL_OBJECT",
  ContentLength: object.size, ContentType: "application/octet-stream", ContentDisposition: "attachment",
};

type ReadCommand = HeadObjectCommand | GetObjectCommand | CopyObjectCommand | DeleteObjectCommand;
function transport(reply: (command: ReadCommand) => unknown) {
  const sent: ReadCommand[] = [];
  const s3 = { async send(command: ReadCommand) { sent.push(command); return reply(command); } } as unknown as S3Client;
  return { port: createChartDirectObjects(s3, { bucket, endpoint }), sent };
}

test("signatures bind size and SHA-256 to exactly one staging path", async () => {
  const client = new S3Client({ endpoint, region: "us-west-004", forcePathStyle: true, requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: { accessKeyId: "testing-only-key", secretAccessKey: "testing-only-secret" } });
  try {
    const port = createChartDirectObjects(client, { bucket, endpoint });
    const { url, headers } = await port.signPut(object, 600);
    const signed = new URL(url);
    expect(signed.origin).toBe(endpoint);
    expect(signed.pathname).toBe(`/${bucket}/${object.key}`);
    expect(signed.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(signed.searchParams.get("X-Amz-SignedHeaders")).toBe("cache-control;content-disposition;content-length;content-type;host;x-amz-checksum-sha256");
    expect(signed.searchParams.has("x-amz-checksum-sha256")).toBe(false);
    expect(headers).toEqual({ "content-type": "application/octet-stream", "content-disposition": "attachment",
      "cache-control": "no-store", "x-amz-checksum-sha256": digest });
    await expect(port.signPut({ ...object, key: `${sha256}.bin` }, 600)).rejects.toThrow();
  } finally { client.destroy(); }
});

test("staging verification pins a B2 version and rejects absent or incompatible provider checksum evidence", async () => {
  const ready = transport(() => stageMetadata);
  expect(await ready.port.verify(object)).toEqual(staged);
  expect(ready.sent[0]?.input).toEqual({ Bucket: bucket, Key: object.key, ChecksumMode: "ENABLED" });
  const missing = transport(() => { throw Object.assign(new Error("Not Found"), { $metadata: { httpStatusCode: 404 } }); });
  expect(await missing.port.verify(object)).toBeNull();
  for (const result of [
    { ...stageMetadata, ChecksumSHA256: undefined, Metadata: { sha256 } },
    { ...stageMetadata, ChecksumSHA256: Buffer.alloc(32).toString("base64") },
    { ...stageMetadata, ContentLength: object.size + 1 },
    { ...stageMetadata, VersionId: "null" },
    { ...stageMetadata, ChecksumType: "COMPOSITE" },
    { ...stageMetadata, ContentType: "text/html" },
  ]) await expect(transport(() => result).port.verify(object)).rejects.toThrow();
});

test("range inspection reads only bounded bytes from the verified immutable version", async () => {
  const result = {
    VersionId: staged.versionId, ContentLength: 3, ContentRange: `bytes 2-4/${object.size}`,
    Body: { transformToWebStream: () => new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(Uint8Array.of(1, 2, 3)); controller.close(); },
    }) },
  };
  const { port, sent } = transport(() => result);
  expect(await port.read(staged, { start: 2, end: 4 })).toEqual(Uint8Array.of(1, 2, 3));
  expect(sent[0]?.input).toEqual({ Bucket: bucket, Key: staged.key, VersionId: staged.versionId, Range: "bytes=2-4" });
  const replaced = transport(() => ({ ...result, VersionId: "4_wrong" }));
  await expect(replaced.port.read(staged, { start: 2, end: 4 })).rejects.toThrow();
  await expect(port.read(staged, { start: 0, end: object.size })).rejects.toThrow();
});

test("source copies force every octet-stream suffix to attachment and reject unsafe destination syntax", async () => {
  for (const extension of ["bin", "ini", "html", "x", "1234567890abcdef"]) {
    const key = `${sha256}.${extension}`;
    const mime = "application/octet-stream; charset=utf-8";
    const { port, sent } = transport(command => command instanceof CopyObjectCommand
      ? { CopySourceVersionId: staged.versionId, VersionId: "4_final" }
      : { ...stageMetadata, VersionId: "4_final", Metadata: { sha256 }, ContentType: mime });
    await port.copy(staged, { key, mime });
    expect(sent[0]?.input).toMatchObject({ Key: key, ContentType: mime, ContentDisposition: "attachment" });
  }
  const { port, sent } = transport(() => ({}));
  for (const key of [`${sha256}.abcdefghijklmnopq`, `${sha256}.png\n`, `${sha256}.PNG`, `${sha256}.png/../ini`, `${sha256}.png?x`, `${"ff".repeat(32)}.ini`])
    await expect(port.copy(staged, { key, mime: "application/octet-stream" })).rejects.toThrow();
  expect(sent).toHaveLength(0);
});

test("server-side promotion copies and verifies pinned versions, and deletion targets only the staging version", async () => {
  const key = `${sha256}.bin`;
  const finalVersion = "4_verified-canonical";
  const finalMetadata = { ...stageMetadata, VersionId: finalVersion, Metadata: { sha256 } };
  const respond = (command: ReadCommand) => command instanceof CopyObjectCommand
    ? { CopySourceVersionId: staged.versionId, VersionId: finalVersion } : finalMetadata;
  const { port, sent } = transport(respond);
  await port.copy(staged, { key, mime: "application/octet-stream" });
  expect(sent[0]).toBeInstanceOf(CopyObjectCommand);
  expect(sent[0]?.input).toMatchObject({ Bucket: bucket, Key: key, CopySource: `${bucket}/${staged.key}?versionId=${staged.versionId}`,
    MetadataDirective: "REPLACE", Metadata: { sha256 }, ContentDisposition: "attachment" });
  expect(sent[1]?.input).toEqual({ Bucket: bucket, Key: key, VersionId: finalVersion, ChecksumMode: "ENABLED" });
  await port.remove(staged);
  expect(sent[2]).toBeInstanceOf(DeleteObjectCommand);
  expect(sent[2]?.input).toEqual({ Bucket: bucket, Key: staged.key, VersionId: staged.versionId });
  const corrupt = transport(command => command instanceof HeadObjectCommand ? { ...finalMetadata, ChecksumSHA256: undefined } : respond(command));
  await expect(corrupt.port.copy(staged, { key, mime: "application/octet-stream" })).rejects.toThrow();
});

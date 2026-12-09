import { afterEach, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import type { DbTransaction } from "./contracts";
import { chartStagingKey } from "./chart-direct-objects";
import * as cas from "./public-cas";

const body = new Blob(["source bytes"]);
const sha256 = createHash("sha256").update("source bytes").digest("hex");
const endpoint = "https://cas.invalid";
const staged = { key: chartStagingKey("c39380ba-1ba5-4256-9c1f-da637ef4e089", sha256), sha256, size: body.size, versionId: "4_stage" };
const canonical = (extension: string) => `${sha256}.${extension}`;
const octet = "application/octet-stream";

type Entry = { mime: string; size: number; sha256: string; disposition?: string };
const entry = (mime: string): Entry => ({ mime, size: body.size, sha256 });
let restoreFetch: (() => void) | undefined;
afterEach(() => { restoreFetch?.(); restoreFetch = undefined; });

// Exercise the real S3 serialization/middleware, but never open a network socket.
function transport() {
  const entries = new Map<string, Entry>();
  const requests: Request[] = [];
  const reserved: string[] = [];
  const fakeFetch = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    expect(url.origin).toBe(endpoint);
    requests.push(request);
    const key = url.pathname.slice("/adxc-files/".length);
    if (request.method === "HEAD") {
      const stored = entries.get(key);
      if (!stored) return new Response(null, { status: 404 });
      return new Response(null, { headers: {
        "content-type": stored.mime, "content-length": String(stored.size),
        "x-amz-meta-sha256": stored.sha256, "x-amz-version-id": "4_final",
        "x-amz-checksum-sha256": Buffer.from(stored.sha256, "hex").toString("base64"),
        ...(stored.disposition ? { "content-disposition": stored.disposition } : {}),
      } });
    }
    expect(request.method).toBe("PUT");
    const copy = request.headers.has("x-amz-copy-source");
    entries.set(key, {
      mime: request.headers.get("content-type") ?? "", sha256: request.headers.get("x-amz-meta-sha256") ?? "",
      size: copy ? staged.size : Number(request.headers.get("content-length")),
      disposition: request.headers.get("content-disposition") ?? undefined,
    });
    return copy ? new Response('<CopyObjectResult><ETag>"test"</ETag><LastModified>2026-01-01T00:00:00Z</LastModified></CopyObjectResult>', {
      headers: { "content-type": "application/xml", "x-amz-copy-source-version-id": staged.versionId, "x-amz-version-id": "4_final" },
    }) : new Response(null);
  };
  const mock = spyOn(globalThis, "fetch").mockImplementation(Object.assign(fakeFetch, { preconnect: fetch.preconnect }));
  restoreFetch = () => mock.mockRestore();
  const store = cas.createPublicCasStore({ endpoint, region: "test-1", accessKeyId: "test-key", secretAccessKey: "test-secret" },
    async (_key, operation) => operation({} as DbTransaction), async key => { reserved.push(key); });
  return { store, entries, requests, reserved };
}

test("source keys preserve only the normalized final filename suffix", () => {
  for (const [path, extension] of [
    ["dir/song.FLAC", "flac"], ["art.JpEg", "jpeg"], ["not-preview.PNG", "png"], ["metadata.JSON", "json"],
    ["config.ini", "ini"], ["a.1234567890ABCDEF", "1234567890abcdef"], ["a.x", "x"], ["dir.v1/no-suffix", "bin"],
    ["a.", "bin"], [".hidden", "bin"], ["a.12345678901234567", "bin"], ["a.p-ng", "bin"],
    ["a.图片", "bin"], ["a.K", "bin"], ["a.png?x", "bin"], ["a.png\n", "bin"], ["a.png/child", "bin"], ["a.png\\child", "bin"],
  ]) expect(cas.publicCasSourceKey(sha256, path)).toBe(canonical(extension));
  for (const hash of ["a".repeat(63), "a".repeat(65), "A".repeat(64), `${sha256}\n`, `../${sha256}`])
    expect(() => cas.publicCasSourceKey(hash, "song.flac")).toThrow();
});

test("source MIME uses the safe known set and jpeg alias, never active or unknown types", () => {
  for (const [path, mime] of [["song.FLAC", "audio/flac"], ["a.jpeg", "image/jpeg"], ["a.png", "image/png"],
    ["a.json", "application/json"], ["a.txt", "text/plain; charset=utf-8"], ["a.ini", octet], ["a.html", octet], ["a.svg", octet], ["a", octet]])
    expect(cas.publicCasSourceMime(path)).toBe(mime);
  expect(cas.publicCasKey(sha256, "image/jpeg")).toBe(canonical("jpg"));
  expect(cas.publicCasKey(sha256, "audio/flac")).toBe(canonical("flac"));
  expect(() => cas.publicCasKey(sha256, "text/html")).toThrow();
});

test("CAS URLs and MIME require one exact digest and a safe lowercase 1..16 character suffix", () => {
  for (const extension of ["jpeg", "png", "json", "ini", "flac", "bin", "x", "1234567890abcdef"]) {
    const key = canonical(extension);
    expect(cas.publicCasUrl(key)).toBe(`https://adxc-s3.saop.cc/${key}`);
    expect(cas.publicCasMime(key)).toBe(extension === "jpeg" ? "image/jpeg" : extension === "ini" || extension === "x" || extension.length === 16 ? octet : cas.publicCasSourceMime(`a.${extension}`));
  }
  for (const key of ["a.png", `${sha256}\n.png`, `${sha256.toUpperCase()}.png`, canonical("PNG"), canonical(""),
    canonical("abcdefghijklmnopq"), canonical("png\n"), canonical("p-ng"), canonical("png/../x"), canonical("png?x"),
    canonical("png#x"), canonical("png%2fx"), canonical("png.exe"), `../${canonical("png")}`, `https://evil.invalid/${canonical("png")}`]) {
    expect(() => cas.publicCasUrl(key)).toThrow();
    expect(cas.publicCasMime(key)).toBeNull();
  }
});

test("HEAD accepts source aliases/unknown suffixes and legacy bin only with matching MIME, hash and bounded size", async () => {
  const { store, entries } = transport();
  for (const [extension, mime] of [["jpeg", "image/jpeg"], ["png", "image/png"], ["json", "application/json"], ["ini", octet], ["flac", "audio/flac"], ["bin", octet]]) {
    const key = canonical(extension);
    entries.set(key, entry(mime));
    expect(await store.head({ key })).toMatchObject({ key, sha256, mime, size: body.size });
  }
  for (const [extension, invalid] of [
    ["ini", entry("text/html")], ["ini", entry("audio/flac")], ["bin", entry("audio/flac")], ["jpeg", entry(octet)],
    ["png", entry("application/json")], ["flac", { ...entry("audio/flac"), sha256: "b".repeat(64) }],
    ["json", { ...entry("application/json"), size: 0 }], ["json", { ...entry("application/json"), size: 128 * 1024 * 1024 + 1 }],
  ] as Array<[string, Entry]>) {
    const key = canonical(extension);
    entries.set(key, invalid);
    await expect(store.head({ key })).rejects.toThrow("STORAGE_UNAVAILABLE");
  }
});

for (const [path, mime, extension] of [
  ["song.FLAC", "audio/flac", "flac"], ["photo.JPEG", "image/jpeg", "jpeg"], ["raw.png", "image/png", "png"],
  ["raw.json", "application/json", "json"], ["readme.TXT", "text/plain; charset=utf-8", "txt"], ["settings.ini", octet, "ini"], ["page.html", octet, "html"], ["file", octet, "bin"],
]) test(`source PUT preserves ${path} and uses safe MIME/disposition`, async () => {
  const { store, entries, reserved, requests } = transport();
  const result = await store.put({ body, sha256, mime, sourcePath: path });
  expect(result.key).toBe(canonical(extension));
  expect(reserved).toEqual([result.key]);
  expect(entries.get(result.key)?.disposition).toBe(mime === octet ? "attachment" : undefined);
  expect(requests.filter(request => request.method === "PUT")).toHaveLength(1);
});

test("source PUT rejects MIME lies, unsafe digests and mismatched bytes before reserving or writing", async () => {
  const { store, requests, reserved } = transport();
  for (const [sourcePath, mime] of [["a.ini", "audio/flac"], ["a.bin", "audio/flac"], ["a.png", "application/json"], ["a.html", "text/html"], ["a.jpeg", octet]])
    await expect(store.put({ body, sha256, mime, sourcePath })).rejects.toThrow();
  await expect(store.put({ body, sha256: "A".repeat(64), mime: octet, sourcePath: "a.ini" })).rejects.toThrow();
  await expect(store.put({ body, sha256: "b".repeat(64), mime: octet, sourcePath: "a.ini" })).rejects.toThrow();
  expect(requests).toHaveLength(0);
  expect(reserved).toHaveLength(0);
});

test("canonical previews retain MIME-derived keys and existing objects are not overwritten", async () => {
  const { store, entries, requests } = transport();
  const key = canonical("jpg");
  entries.set(key, entry("image/jpeg"));
  expect((await store.put({ body, sha256, mime: "image/jpeg" })).key).toBe(key);
  expect((await store.put({ body, sha256, mime: "image/jpeg", sourcePath: "raw.JPEG" })).key).toBe(canonical("jpeg"));
  expect(requests.filter(request => request.method === "PUT").map(request => new URL(request.url).pathname)).toEqual([`/adxc-files/${canonical("jpeg")}`]);
  entries.set(canonical("png"), entry("image/png"));
  await expect(store.put({ body, sha256, mime: "application/json", sourcePath: "raw.png" })).rejects.toThrow();
  expect(entries.get(canonical("png"))?.mime).toBe("image/png");
});

for (const [path, mime, extension] of [["a.JPEG", "image/jpeg", "jpeg"], ["a.png", "image/png", "png"],
  ["a.json", "application/json", "json"], ["a.FLAC", "audio/flac", "flac"], ["a.ini", octet, "ini"], ["a.bin", octet, "bin"]])
  test(`source promotion preserves ${path} and forces unknown types to attachment`, async () => {
    const { store, entries, requests } = transport();
    const key = canonical(extension);
    expect(await store.direct!.promote(staged, { key, mime, sourcePath: path })).toMatchObject({ key, mime, size: body.size });
    expect(entries.get(key)?.disposition).toBe(mime === octet ? "attachment" : undefined);
    expect(requests.find(request => request.method === "PUT")?.headers.get("x-amz-copy-source")).toContain(`?versionId=${staged.versionId}`);
  });

test("promotion keeps canonical policy without sourcePath, rejects arbitrary key/MIME and checks staged size", async () => {
  const { store, entries, requests } = transport();
  for (const destination of [
    { key: canonical("jpeg"), mime: "image/jpeg" },
    { key: canonical("ini"), mime: "audio/flac", sourcePath: "a.ini" },
    { key: canonical("bin"), mime: "audio/flac", sourcePath: "a.ini" },
    { key: canonical("png"), mime: "application/json", sourcePath: "a.png" },
  ]) await expect(store.direct!.promote(staged, destination)).rejects.toThrow();
  expect(requests).toHaveLength(0);
  entries.set(canonical("jpg"), entry("image/jpeg"));
  expect((await store.direct!.promote(staged, { key: canonical("jpg"), mime: "image/jpeg" })).key).toBe(canonical("jpg"));
  entries.set(canonical("ini"), { ...entry(octet), size: body.size + 1 });
  await expect(store.direct!.promote(staged, { key: canonical("ini"), mime: octet, sourcePath: "a.ini" })).rejects.toThrow();
  expect(requests.filter(request => request.method === "PUT")).toHaveLength(0);
});

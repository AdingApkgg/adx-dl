import {
  CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, type S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { publicB2FileExtension } from "@/shared/downloads";
import { StorageError, StorageUnavailableError } from "./errors";

export const CHART_STAGING_PREFIX = "chart-staging/";
const sessionPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const digestPattern = /^[0-9a-f]{64}$/u;
const versionPattern = /^[A-Za-z0-9._~-]{1,1024}$/u;
const maxStagedSize = 128 * 1024 * 1024;
const maxReadSize = 8 * 1024 * 1024;
const stagingType = "application/octet-stream";
const stagingDisposition = "attachment";
const stagingCache = "no-store";
const checksumHeader = "x-amz-checksum-sha256";

export type ChartStagedObject = { key: string; sha256: string; size: number };
export type VerifiedChartStaging = ChartStagedObject & { versionId: string };
export type ChartDirectObjects = {
  signPut(object: ChartStagedObject, expiresIn: number): Promise<{ url: string; headers: Record<string, string> }>;
  verify(object: ChartStagedObject, signal?: AbortSignal): Promise<VerifiedChartStaging | null>;
  read(staged: VerifiedChartStaging, range: { start: number; end: number }, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>>;
  copy(staged: VerifiedChartStaging, destination: { key: string; mime: string }, signal?: AbortSignal): Promise<void>;
  remove(staged: VerifiedChartStaging, signal?: AbortSignal): Promise<void>;
};

export function chartStagingKey(sessionId: string, sha256: string): string {
  if (!sessionPattern.test(sessionId) || !digestPattern.test(sha256)) throw new TypeError("Invalid chart staging identity");
  return `${CHART_STAGING_PREFIX}${sessionId}/${sha256}`;
}

function validateStaging({ key, sha256, size }: ChartStagedObject) {
  const [, sessionId = ""] = key.split("/");
  if (key !== chartStagingKey(sessionId, sha256) || !Number.isSafeInteger(size) || size < 1 || size > maxStagedSize)
    throw new TypeError("Invalid chart staging object");
}

function validVersion(versionId?: string): versionId is string {
  return typeof versionId === "string" && versionId !== "null" && versionPattern.test(versionId);
}

function validateVersion(staged: VerifiedChartStaging) {
  validateStaging(staged);
  if (!validVersion(staged.versionId)) throw new TypeError("Invalid chart staging version");
}

function checksum(sha256: string) {
  return Buffer.from(sha256, "hex").toString("base64");
}

function deadline(signal: AbortSignal | undefined, milliseconds: number) {
  const timeout = AbortSignal.timeout(milliseconds);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function missing(error: unknown) {
  return !!error && typeof error === "object" && "$metadata" in error &&
    (error.$metadata as { httpStatusCode?: number } | undefined)?.httpStatusCode === 404;
}

export function createChartDirectObjects(client: S3Client, { bucket, endpoint }: { bucket: string; endpoint: string }): ChartDirectObjects {
  const origin = new URL(endpoint).origin;

  return {
    async signPut(object, expiresIn) {
      validateStaging(object);
      if (!Number.isSafeInteger(expiresIn) || expiresIn < 1 || expiresIn > 900) throw new TypeError("Invalid chart upload expiry");
      const headers = {
        "content-type": stagingType,
        "content-disposition": stagingDisposition,
        "cache-control": stagingCache,
        [checksumHeader]: checksum(object.sha256),
      };
      const command = new PutObjectCommand({
        Bucket: bucket, Key: object.key, ContentLength: object.size, ContentType: stagingType,
        ContentDisposition: stagingDisposition, CacheControl: stagingCache, ChecksumSHA256: headers[checksumHeader],
      });
      // The browser supplies Content-Length automatically from the Blob body.
      const url = await getSignedUrl(client, command, {
        expiresIn,
        signableHeaders: new Set(["content-length", ...Object.keys(headers)]),
        unhoistableHeaders: new Set([checksumHeader]),
      });
      const parsed = new URL(url);
      const signed = parsed.searchParams.get("X-Amz-SignedHeaders")?.split(";") ?? [];
      const needed = ["host", "content-length", ...Object.keys(headers)];
      if (parsed.origin !== origin || parsed.pathname !== `/${bucket}/${object.key}` ||
          signed.length !== needed.length || !needed.every(header => signed.includes(header)))
        throw new StorageUnavailableError();
      return { url, headers };
    },

    async verify(object, signal) {
      validateStaging(object);
      const result = await client.send(new HeadObjectCommand({
        Bucket: bucket, Key: object.key, ChecksumMode: "ENABLED",
      }), { abortSignal: deadline(signal, 12_000) }).catch(error => {
        signal?.throwIfAborted();
        if (missing(error)) return null;
        throw new StorageUnavailableError();
      });
      if (!result) return null;
      if (!result.ChecksumSHA256 || !validVersion(result.VersionId) ||
          (result.ChecksumType && result.ChecksumType !== "FULL_OBJECT")) throw new StorageUnavailableError();
      if (result.ContentLength !== object.size || result.ChecksumSHA256 !== checksum(object.sha256))
        throw new StorageError(409, "HASH_MISMATCH");
      if (result.ContentType !== stagingType || result.ContentDisposition !== stagingDisposition || result.ContentEncoding)
        throw new StorageError(400, "INVALID_UPLOAD");
      return { ...object, versionId: result.VersionId };
    },

    async read(staged, { start, end }, signal) {
      validateVersion(staged);
      const length = end - start + 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end >= staged.size ||
          length < 1 || length > maxReadSize) throw new RangeError("Invalid chart staging range");
      const abortSignal = deadline(signal, 30_000);
      try {
        const result = await client.send(new GetObjectCommand({
          Bucket: bucket, Key: staged.key, VersionId: staged.versionId, Range: `bytes=${start}-${end}`,
        }), { abortSignal });
        if (!result.Body) throw new StorageUnavailableError();
        const reader = result.Body.transformToWebStream().getReader();
        try {
          const full = start === 0 && length === staged.size;
          if (result.VersionId !== staged.versionId || result.ContentLength !== length ||
              (result.ContentRange !== `bytes ${start}-${end}/${staged.size}` && !(full && !result.ContentRange)))
            throw new StorageUnavailableError();
          const bytes = new Uint8Array(length);
          let position = 0;
          for (;;) {
            abortSignal.throwIfAborted();
            const { done, value } = await reader.read();
            if (done) break;
            if (position + value.byteLength > length) throw new StorageUnavailableError();
            bytes.set(value, position);
            position += value.byteLength;
          }
          if (position !== length) throw new StorageUnavailableError();
          return bytes;
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      } catch {
        signal?.throwIfAborted();
        throw new StorageUnavailableError();
      }
    },

    async copy(staged, { key, mime }, signal) {
      validateVersion(staged);
      if (!key.startsWith(`${staged.sha256}.`) || publicB2FileExtension(key) === null)
        throw new TypeError("Invalid chart CAS destination");
      try {
        const copied = await client.send(new CopyObjectCommand({
          Bucket: bucket, Key: key, CopySource: `${bucket}/${staged.key}?versionId=${encodeURIComponent(staged.versionId)}`,
          MetadataDirective: "REPLACE", Metadata: { sha256: staged.sha256 }, ContentType: mime,
          CacheControl: "public, max-age=3600, immutable",
          ...(mime.split(";", 1)[0] === stagingType ? { ContentDisposition: stagingDisposition } : {}),
        }), { abortSignal: deadline(signal, 90_000) });
        if (copied.CopySourceVersionId !== staged.versionId || !validVersion(copied.VersionId))
          throw new StorageUnavailableError();
        const result = await client.send(new HeadObjectCommand({
          Bucket: bucket, Key: key, VersionId: copied.VersionId, ChecksumMode: "ENABLED",
        }), { abortSignal: deadline(signal, 12_000) });
        if (result.VersionId !== copied.VersionId || result.ChecksumSHA256 !== checksum(staged.sha256) ||
            result.ContentLength !== staged.size || result.Metadata?.sha256 !== staged.sha256 ||
            result.ContentType?.split(";", 1)[0] !== mime.split(";", 1)[0]) throw new StorageUnavailableError();
      } catch {
        signal?.throwIfAborted();
        throw new StorageUnavailableError();
      }
    },

    async remove(staged, signal) {
      validateVersion(staged);
      try {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: staged.key, VersionId: staged.versionId }),
          { abortSignal: deadline(signal, 12_000) });
      } catch (error) {
        signal?.throwIfAborted();
        if (!missing(error)) throw new StorageUnavailableError();
      }
    },
  };
}

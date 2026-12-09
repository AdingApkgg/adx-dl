import { createHash } from "node:crypto";
import { FetchHttpHandler } from "@smithy/fetch-http-handler";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectVersionsCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { publicB2FileExtension, publicB2FileUrl } from "@/shared/downloads";
import { sql } from "drizzle-orm";
import type { DbTransaction, ObjectRead, StorageContext } from "./contracts";
import { ObjectMissingError, StorageUnavailableError } from "./errors";
import { createChartDirectObjects, type ChartDirectObjects, type VerifiedChartStaging } from "./chart-direct-objects";

export const PUBLIC_CAS_BUCKET = "adxc-files";
const bucket = PUBLIC_CAS_BUCKET;
const hashPattern = /^[0-9a-f]{64}$/u;
const maxObjectSize = 128 * 1024 * 1024;
const extensions = {
  "text/plain": "txt",
  "application/json": "json",
  "application/octet-stream": "bin",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/wav": "wav",
  "audio/aac": "aac",
  "audio/mp4": "m4a",
  "audio/flac": "flac",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/x-matroska": "mkv",
  "video/quicktime": "mov",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
} as const;
const mimeByExtension = new Map<string, string>(Object.entries(extensions).map(([mime, extension]) => [extension, mime]));
mimeByExtension.set("jpeg", "image/jpeg");

export function publicCasMime(key: string): string | null {
  const extension = publicB2FileExtension(key);
  return extension === null ? null : mimeByExtension.get(extension) ?? "application/octet-stream";
}

function sourceExtension(path: string): string {
  const filename = path.split(/[\\/]/u).at(-1) ?? "";
  const dot = filename.lastIndexOf(".");
  const extension = dot > 0 ? filename.slice(dot + 1) : "";
  return extension.length >= 1 && extension.length <= 16 && !/[^A-Za-z0-9]/u.test(extension)
    ? extension.toLowerCase() : "bin";
}

export function publicCasSourceKey(sha256: string, path: string): string {
  // The URL builder validates the digest and suffix without interpreting paths.
  const key = `${sha256}.${sourceExtension(path)}`;
  publicCasUrl(key);
  return key;
}

export function publicCasSourceMime(path: string): string {
  const mime = mimeByExtension.get(sourceExtension(path)) ?? "application/octet-stream";
  return mime === "text/plain" ? "text/plain; charset=utf-8" : mime;
}

export type PublicCasObject = {
  key: string;
  sha256: string;
  size: number;
  mime: string;
  url: string;
};
type ReadKey = { key: string; signal?: AbortSignal };
export type PublicCasStore = {
  direct?: ChartDirectObjects & {
    origin: string;
    claim(key: string): Promise<void>;
    promote(staged: VerifiedChartStaging, destination: { key: string; mime: string; sourcePath?: string }, signal?: AbortSignal): Promise<PublicCasObject>;
  };
  put(input: { body: Blob; sha256: string; mime: string; sourcePath?: string; signal?: AbortSignal }): Promise<PublicCasObject>;
  head(input: ReadKey): Promise<PublicCasObject | null>;
  get(input: ReadKey & { range?: { start: number; end: number } }): Promise<ObjectRead>;
  remove(input: ReadKey): Promise<void>;
};

export function publicCasKey(sha256: string, mime: string): string {
  const base = mime.split(";", 1)[0];
  const extension = extensions[base as keyof typeof extensions];
  if (sha256.length !== 64 || !hashPattern.test(sha256) || !Object.hasOwn(extensions, base) || !extension)
    throw new TypeError("Invalid public CAS object");
  return `${sha256}.${extension}`;
}
export function publicCasUrl(key: string): string {
  const extension = publicB2FileExtension(key);
  if (extension === null) throw new TypeError("Invalid public CAS key");
  return publicB2FileUrl(key.slice(0, 64), extension);
}

function writeKey(sha256: string, mime: string, sourcePath?: string): string {
  if (sourcePath === undefined) return publicCasKey(sha256, mime);
  if (mime.split(";", 1)[0] !== publicCasSourceMime(sourcePath).split(";", 1)[0])
    throw new TypeError("Invalid public CAS source MIME");
  return publicCasSourceKey(sha256, sourcePath);
}

function status(error: unknown): number | undefined {
  if (error instanceof Error && "$metadata" in error)
    return (error.$metadata as { httpStatusCode?: number } | undefined)?.httpStatusCode;
  return undefined;
}

const retryableTransport = new Set(["ERR_SOCKET_CLOSED", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "UND_ERR_SOCKET", "ConnectionClosed", "ConnectionRefused", "FailedToOpenSocket"]);

async function retryTransport<T>(
  operation: (signal: AbortSignal) => Promise<T>, signal: AbortSignal | undefined, timeout: number,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(timeout);
    const request = signal ? AbortSignal.any([signal, deadline]) : deadline;
    try {
      return await operation(request);
    } catch (error) {
      signal?.throwIfAborted();
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      if (attempt >= 3 || !(deadline.aborted || retryableTransport.has(code) ||
        [408, 429, 500, 502, 503, 504].includes(status(error) ?? 0))) throw error;
      await Bun.sleep(350 * 2 ** attempt);
    }
  }
}

function metadata(key: string, value: {
  ContentLength?: number;
  ContentType?: string;
  Metadata?: Record<string, string>;
}): PublicCasObject {
  const url = publicCasUrl(key);
  const sha256 = key.slice(0, 64);
  const { ContentLength: size, ContentType: mime } = value;
  if (!Number.isSafeInteger(size) || size === undefined || size < 1 || size > maxObjectSize ||
      !mime || publicCasMime(key) !== mime.split(";", 1)[0] || value.Metadata?.sha256 !== sha256)
    throw new StorageUnavailableError();
  return { key, url, sha256, size, mime };
}

async function verifyBody(body: Blob, sha256: string, signal?: AbortSignal) {
  const hash = createHash("sha256");
  for await (const bytes of body.stream()) {
    signal?.throwIfAborted();
    hash.update(bytes);
  }
  if (hash.digest("hex") !== sha256) throw new TypeError("Public CAS body does not match its key");
}

type CasWriteLock = <T>(key: string, operation: (tx: DbTransaction) => Promise<T>) => Promise<T>;
type ReserveObject = (key: string, tx?: DbTransaction) => Promise<void>;

export function publicCasWriteLock(db: StorageContext["db"]): CasWriteLock {
  return (key, operation) => db.transaction(async tx => {
    await tx.execute(sql`set local lock_timeout = '10s'`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 832464380::bigint))`);
    return operation(tx);
  });
}

export function createPublicCasStore(config: {
  endpoint: string; region: string; accessKeyId: string; secretAccessKey: string;
}, lockWrite: CasWriteLock, reserve: ReserveObject): PublicCasStore {
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    maxAttempts: 1,
    requestHandler: new FetchHttpHandler(),
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const requestSignal = (signal?: AbortSignal) =>
    signal ? AbortSignal.any([signal, AbortSignal.timeout(90_000)]) : AbortSignal.timeout(90_000);
  const head: PublicCasStore["head"] = async ({ key, signal }) => {
    publicCasUrl(key);
    try {
      const result = await retryTransport(abortSignal =>
        client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }), { abortSignal }), signal, 12_000);
      return metadata(key, result);
    } catch (error) {
      if (status(error) === 404) return null;
      throw new StorageUnavailableError();
    }
  };
  const writes = new Map<string, Promise<PublicCasObject>>();
  const objects = createChartDirectObjects(client, { bucket, endpoint: config.endpoint });
  return {
    head,
    direct: {
      ...objects,
      origin: config.endpoint,
      claim(key) {
        publicCasUrl(key);
        return lockWrite(key, tx => reserve(key, tx));
      },
      async promote(staged, destination, signal) {
        const { key, mime, sourcePath } = destination;
        if (key !== writeKey(staged.sha256, mime, sourcePath)) throw new StorageUnavailableError();
        return lockWrite(key, async tx => {
          await reserve(key, tx);
          const existing = await head({ key, signal });
          if (!existing) await objects.copy(staged, destination, signal);
          const saved = existing ?? await head({ key, signal });
          if (!saved || saved.size !== staged.size || saved.sha256 !== staged.sha256 ||
              saved.mime.split(";", 1)[0] !== mime.split(";", 1)[0]) throw new StorageUnavailableError();
          return saved;
        });
      },
    },
    async put({ body, sha256, mime, sourcePath, signal }) {
      const key = writeKey(sha256, mime, sourcePath);
      if (body.size < 1 || body.size > maxObjectSize) throw new TypeError("Invalid public CAS object size");
      await verifyBody(body, sha256, signal);
      await reserve(key);
      let write = writes.get(key);
      if (!write) {
        write = lockWrite(key, async () => {
          signal?.throwIfAborted();
          try {
            const existing = await retryTransport(async abortSignal => {
              // A previous request can finish on the provider after its socket closes.
              const present = await head({ key, signal: abortSignal });
              if (present) return present;
              await client.send(new PutObjectCommand({
                Bucket: bucket, Key: key, Body: body, ContentLength: body.size, ContentType: mime,
                Metadata: { sha256 },
                CacheControl: "public, max-age=3600, immutable",
                ...(mime.split(";", 1)[0] === "application/octet-stream" ? { ContentDisposition: "attachment" } : {}),
              }), { abortSignal });
            }, signal, 90_000);
            if (existing) return existing;
          } catch {
            const stored = await head({ key, signal });
            if (stored) return stored;
            throw new StorageUnavailableError();
          }
          const stored = await head({ key, signal });
          if (!stored) throw new StorageUnavailableError();
          return stored;
        });
        writes.set(key, write);
      }
      try {
        const result = await write;
        if (result.size !== body.size || result.sha256 !== sha256 ||
            result.mime.split(";", 1)[0] !== mime.split(";", 1)[0]) throw new StorageUnavailableError();
        return result;
      } finally {
        if (writes.get(key) === write) writes.delete(key);
      }
    },
    async get({ key, range, signal }) {
      publicCasUrl(key);
      try {
        const response = await retryTransport(abortSignal => client.send(new GetObjectCommand({
          Bucket: bucket, Key: key,
          ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}),
        }), { abortSignal }), signal, 45_000);
        if (!response.Body) throw new StorageUnavailableError();
        return { ...metadata(key, response), body: response.Body.transformToWebStream() };
      } catch (error) {
        if (status(error) === 404) throw new ObjectMissingError();
        throw new StorageUnavailableError();
      }
    },
    async remove({ key, signal }) {
      publicCasUrl(key);
      try {
        const abortSignal = requestSignal(signal);
        const versions: string[] = [];
        const markers: string[] = [];
        let keyMarker: string | undefined;
        let versionMarker: string | undefined;
        for (;;) {
          const page = await retryTransport(attemptSignal => client.send(new ListObjectVersionsCommand({
            Bucket: bucket, Prefix: key, MaxKeys: 100, KeyMarker: keyMarker, VersionIdMarker: versionMarker,
          }), { abortSignal: attemptSignal }), abortSignal, 12_000);
          for (const version of page.Versions ?? []) {
            if (version.Key === key && version.VersionId) versions.push(version.VersionId);
          }
          for (const marker of page.DeleteMarkers ?? []) {
            if (marker.Key === key && marker.VersionId) markers.push(marker.VersionId);
          }
          if (!page.IsTruncated) break;
          if (!page.NextKeyMarker ||
            (page.NextKeyMarker === keyMarker && page.NextVersionIdMarker === versionMarker))
            throw new StorageUnavailableError();
          keyMarker = page.NextKeyMarker;
          versionMarker = page.NextVersionIdMarker;
        }
        // Keep the newest version visible until every older copy is removed.
        for (const version of [...versions.reverse(), ...markers])
          await retryTransport(attemptSignal => client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key, VersionId: version }),
            { abortSignal: attemptSignal }), abortSignal, 12_000);
        if (await head({ key, signal: abortSignal })) throw new StorageUnavailableError();
      } catch {
        throw new StorageUnavailableError();
      }
    },
  };
}

export function publicCasFromEnv(env: NodeJS.ProcessEnv, db: StorageContext["db"]): PublicCasStore | undefined {
  const { PUBLIC_CAS_S3_ENDPOINT: endpoint, PUBLIC_CAS_S3_REGION: region,
    PUBLIC_CAS_S3_KEY_ID: accessKeyId, PUBLIC_CAS_S3_KEY_SECRET: secretAccessKey } = env;
  if (![endpoint, region, accessKeyId, secretAccessKey].some(Boolean)) return undefined;
  if (!region || !/^[a-z0-9-]+$/u.test(region) || endpoint !== `https://s3.${region}.backblazeb2.com` ||
      !accessKeyId || !secretAccessKey) throw new Error("Invalid public CAS configuration");
  return createPublicCasStore({ endpoint, region, accessKeyId, secretAccessKey }, publicCasWriteLock(db),
    async (key, tx) => {
      await (tx ?? db).execute(sql`insert into public_cas_objects (key, claimed_until)
        values (${key}, clock_timestamp() + interval '20 minutes')
        on conflict (key) do update set claimed_until=excluded.claimed_until`);
    });
}

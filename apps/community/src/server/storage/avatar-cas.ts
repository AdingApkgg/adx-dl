import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { and, eq, inArray } from "drizzle-orm";
import { COMPACT_AVATAR_PATH } from "@/shared/avatar";
import type { AvatarDto } from "@/shared/storage";
import { processCompactAvatar } from "../../media-worker/avatar-process";
import { avatarMutations, blobBlocks, userAvatars } from "../db/schema";
import { avatarCasObjects } from "../db/schema/avatar-cas";
import { avatarMutationDigest, setAvatar } from "./avatars";
import type { StorageContext } from "./contracts";
import type { MediaDrain } from "./drain";
import { StorageError, StorageUnavailableError } from "./errors";
import { mediaDenial } from "./files";
import { publicCasKey, publicCasUrl } from "./public-cas";
import { publishedCompactAvatar } from "./avatar-cas-queries";
import { AVATAR_RULE } from "./rules";
import { withStorageTransaction } from "./transactions";
import { checkStorageDisk } from "./usage";
import { UUID_PATTERN } from "./uploads";

export const COMPACT_AVATAR_BODY_LIMIT = AVATAR_RULE.maxSize + 16_384;
let uploadActive = false;

export async function withCompactAvatarUpload<T>(run: () => Promise<T>): Promise<T> {
  if (uploadActive) throw new StorageError(503, "STORAGE_BUSY", "STORAGE_BUSY", 1);
  uploadActive = true;
  try {
    return await run();
  } finally {
    uploadActive = false;
  }
}

export async function readCompactAvatarInput(request: Request, signal = request.signal): Promise<File> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(contentType))
    throw new StorageError(415, "TYPE_NOT_ALLOWED");
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > COMPACT_AVATAR_BODY_LIMIT))
    throw new StorageError(413, "FILE_TOO_LARGE");
  const reader = request.body?.getReader();
  if (!reader) throw new StorageError(400, "INVALID_UPLOAD");
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", abort, { once: true });
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > COMPACT_AVATAR_BODY_LIMIT) {
        void reader.cancel().catch(() => {});
        throw new StorageError(413, "FILE_TOO_LARGE");
      }
      // Stable bytes owned by this request. A BYOB buffer could be reused.
      chunks.push(Uint8Array.from(value));
    }
  } finally {
    signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
  if (declared && Number(declared) !== size) throw new StorageError(400, "INVALID_UPLOAD");
  const form = await new Response(new Blob(chunks), { headers: { "content-type": contentType } })
    .formData().catch(() => null);
  const file = form?.get("file");
  if (!form || Array.from(form.keys()).length !== 1 || !file || typeof file === "string")
    throw new StorageError(400, "INVALID_UPLOAD");
  if (file.size < 1 || file.size > AVATAR_RULE.maxSize)
    throw new StorageError(413, "FILE_TOO_LARGE");
  return file;
}

export async function saveCompactAvatar(
  ctx: StorageContext,
  userId: string,
  file: File,
  expectedRevision: number,
  key: string,
  signal: AbortSignal,
): Promise<AvatarDto> {
  if (!ctx.publicCas) throw new StorageError(409, "PURPOSE_NOT_AVAILABLE");
  if (!UUID_PATTERN.test(key) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    throw new StorageError(400, "INVALID_UPLOAD");
  if (file.size < 1 || file.size > AVATAR_RULE.maxSize) throw new StorageError(413, "FILE_TOO_LARGE");
  const sourceSha256 = createHash("sha256").update(new Uint8Array(await file.arrayBuffer())).digest("hex");
  const digest = avatarMutationDigest({ fileId: null, expectedRevision, compact: { objectId: "", sourceSha256 } });
  const [replay] = await ctx.db.select().from(avatarMutations).where(and(
    eq(avatarMutations.userId, userId), eq(avatarMutations.idempotencyKey, key),
  ));
  if (replay) {
    if (replay.requestDigest !== digest) throw new StorageError(409, "IDEMPOTENCY_CONFLICT");
    return { image: replay.resultImage, avatarRevision: replay.resultRevision };
  }
  const [current] = await ctx.db.select({ revision: userAvatars.revision }).from(userAvatars)
    .where(eq(userAvatars.userId, userId));
  if ((current?.revision ?? 0) !== expectedRevision) throw new StorageError(409, "AVATAR_CHANGED");
  if ((await ctx.db.select().from(blobBlocks).where(eq(blobBlocks.sha256, sourceSha256))).length)
    throw new StorageError(400, "HASH_BLOCKED");
  await checkStorageDisk(ctx);
  const directory = await mkdtemp(join(tmpdir(), "avatar-compact-"));
  try {
    const input = join(directory, "input");
    await Bun.write(input, file, { mode: 0o600 });
    const id = await storeCompactAvatarPair(ctx, input, directory, signal);
    return await setAvatar(ctx, userId, { fileId: null, expectedRevision, compact: { objectId: id, sourceSha256 } }, key);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function storeCompactAvatarPair(ctx: StorageContext, input: string, directory: string, signal: AbortSignal) {
  const store = ctx.publicCas;
  if (!store) throw new StorageUnavailableError();
  const webpPath = join(directory, "output.webp");
  const avifPath = join(directory, "output.avif");
  const [webp, avif] = await processCompactAvatar(input, webpPath, avifPath, signal);
  await rm(input, { force: true });
  if ((await ctx.db.select().from(blobBlocks)
    .where(inArray(blobBlocks.sha256, [webp.hash, avif.hash]))).length)
    throw new StorageError(400, "HASH_BLOCKED");
  const id = createHash("sha256").update(`avatar-v2:${webp.hash}:${avif.hash}`).digest("hex");
  // Register expected keys first so failed uploads can still be reconciled.
  await withStorageTransaction(ctx.db, (tx) => tx.insert(avatarCasObjects).values({
    id, webpSha256: webp.hash, webpSize: webp.size, avifSha256: avif.hash, avifSize: avif.size,
  }).onConflictDoNothing().then(() => {}));
  for (const [path, output] of [[webpPath, webp], [avifPath, avif]] as const) {
    const result = await store.put({
      body: Bun.file(path), sha256: output.hash, mime: output.mime, signal,
    });
    if (result.key !== publicCasKey(output.hash, output.mime) ||
        result.sha256 !== output.hash || result.size !== output.size || result.mime !== output.mime)
      throw new StorageUnavailableError();
  }
  signal.throwIfAborted();
  return id;
}

export async function readCompactAvatar(
  ctx: StorageContext,
  drain: MediaDrain,
  request: Request,
  rawTarget: string,
): Promise<Response> {
  const match = COMPACT_AVATAR_PATH.exec(rawTarget);
  if (!match || !["GET", "HEAD"].includes(request.method)) return mediaDenial();
  if (!ctx.publicCas) return mediaDenial(503, "STORAGE_UNAVAILABLE");
  const [, id, extension] = match;
  let ticket: ReturnType<MediaDrain["register"]> = null;
  try {
    ticket = drain.register(id);
    if (!ticket) return mediaDenial();
    const signal = AbortSignal.any([request.signal, ticket.signal]);
    const object = await publishedCompactAvatar(ctx.db, { id });
    if (!object || signal.aborted) return mediaDenial();
    const avif = extension === "avif";
    const mime = avif ? "image/avif" : "image/webp";
    const sha256 = avif ? object.avifSha256 : object.webpSha256;
    return new Response(null, { status: 307, headers: {
      location: publicCasUrl(publicCasKey(sha256, mime)), "cache-control": "private, no-store",
    } });
  } catch {
    return mediaDenial(503, "STORAGE_UNAVAILABLE");
  } finally {
    ticket?.release();
  }
}

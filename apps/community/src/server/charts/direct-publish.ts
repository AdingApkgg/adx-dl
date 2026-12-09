import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { isNestedChartArchive } from "@/shared/chart-archive";
import { chartDirectUploads } from "../db/schema";
import { chartStagingKey, type VerifiedChartStaging } from "../storage/chart-direct-objects";
import type { StorageContext } from "../storage/contracts";
import { StorageError, StorageUnavailableError } from "../storage/errors";
import { publicCasKey, publicCasSourceKey, type PublicCasObject } from "../storage/public-cas";
import { withStorageTransaction } from "../storage/transactions";
import { lockUploadAccounting, storageTime } from "../storage/usage";
import { sha256Blob, verifiedCasManifest, type CasChartAsset, type CasChartFile } from "./cas-manifest";
import { allowChartCasDigests, browserChartFingerprint, checkBrowserPublication, finishBrowserPublication, publishBrowserChart, type PublishInput } from "./cas-publish";
import { ChartImportError } from "./errors";
import { assertNoOfficialChartNotation } from "./official-chart-policy";
import { inspectLooseChartAssets, looseChartSourceMime, selectLooseChartAssets } from "./package-validation";

const mib = 1024 * 1024;
const expandedLimit = 128 * mib;
const uploadLifetime = 20 * 60 * 1000;
const finalizationWindow = 3 * 60 * 1000;
const signedLifetime = 15 * 60;
const resumeWindow = 60 * 60 * 1000;
const parallelObjects = 6;
const emptySha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
export const chartSha256 = z.string().regex(/^[a-f0-9]{64}$/u);
export const looseChartFileSchema = z.object({
  path: z.string().min(1).max(240),
  size: z.number().int().min(0).max(expandedLimit),
  sha256: chartSha256,
}).strict();
type LooseFile = z.infer<typeof looseChartFileSchema>;

export type DirectChartSnapshot = {
  input: PublishInput;
  archiveSha256: string;
  files: LooseFile[];
};

function chartFormat<T>(operation: () => T): T {
  try { return operation(); }
  catch (error) {
    if (error instanceof ChartImportError) throw new StorageError(400, error.code);
    throw error;
  }
}

function describe(files: LooseFile[]) {
  const sizesByHash = new Map<string, number>();
  const paths = new Set<string>();
  let size = 0;
  for (const file of files) {
    const components = file.path.split("/");
    const lower = file.path.toLowerCase();
    if (Buffer.byteLength(file.path, "utf8") > 240 || file.path !== file.path.normalize("NFC")
      || /^[a-z]:|[\\\p{Cc}]/iu.test(file.path) || components.length > 8
      || components.some(part => !part || part === "." || part === ".." || /^(?:__MACOSX|\.DS_Store)$/iu.test(part))
      || paths.has(lower) || (file.size === 0) !== (file.sha256 === emptySha256)
      || (sizesByHash.has(file.sha256) && sizesByHash.get(file.sha256) !== file.size)) {
      throw new ChartImportError("CHART_PACKAGE_INVALID");
    }
    if (isNestedChartArchive(file.path, new Uint8Array())) throw new ChartImportError("CHART_ARCHIVE_UNSUPPORTED");
    paths.add(lower);
    sizesByHash.set(file.sha256, file.size);
    size += file.size;
  }
  if (!size || size > expandedLimit) throw new ChartImportError("CHART_EXPANDED_LIMIT");
  const assets = selectLooseChartAssets(files);
  const sources = files.map(file => {
    const mime = looseChartSourceMime(file, assets);
    return { file, mime, key: file.size ? publicCasSourceKey(file.sha256, file.path) : null };
  });
  return { assets, size, sources };
}

async function forObjects<T, R>(items: readonly T[], action: (item: T) => Promise<R>) {
  const accumulated: R[] = [];
  for (let index = 0; index < items.length; index += parallelObjects) {
    accumulated.push(...await Promise.all(items.slice(index, index + parallelObjects).map(action)));
  }
  return accumulated;
}

function comparePath(a: LooseFile, b: LooseFile) {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

function storeForDirectCharts(ctx: StorageContext) {
  const store = ctx.publicCas;
  if (!store?.direct) throw new StorageUnavailableError();
  return { store, direct: store.direct };
}

function checkCanonical(object: PublicCasObject, file: LooseFile, mime: string) {
  if (object.sha256 !== file.sha256 || object.size !== file.size || object.mime.split(";")[0] !== mime.split(";")[0]) {
    throw new StorageUnavailableError();
  }
  return object;
}

export async function prepareDirectChart(ctx: StorageContext, ownerId: string, snapshot: DirectChartSnapshot, signal?: AbortSignal) {
  const { store, direct } = storeForDirectCharts(ctx);
  const files = [...snapshot.files].sort(comparePath);
  const { size, sources } = chartFormat(() => describe(files));
  const looseManifest = JSON.stringify(files);
  const { fingerprint } = browserChartFingerprint(snapshot.input, snapshot.archiveSha256, looseManifest);
  const { fingerprint: legacy } = browserChartFingerprint(snapshot.input, snapshot.archiveSha256);
  const lease = await withStorageTransaction(ctx.db, async tx => {
    await lockUploadAccounting(tx, ownerId);
    const receipt = await checkBrowserPublication(tx, ownerId, snapshot.input, fingerprint, size, legacy);
    if (receipt) return { receipt } as const;
    await allowChartCasDigests(tx, [snapshot.archiveSha256, ...files.map(file => file.sha256)]);
    const now = await storageTime(tx);
    const [pending] = await tx.select().from(chartDirectUploads).where(eq(chartDirectUploads.ownerId, ownerId));
    if (pending && pending.expiresAt > now && pending.fingerprint !== fingerprint) {
      throw new StorageError(409, "UPLOAD_INCOMPLETE");
    }
    const resumable = pending?.fingerprint === fingerprint && pending.expiresAt.getTime() + resumeWindow > now.getTime();
    const next = { ownerId, id: resumable ? pending.id : crypto.randomUUID(), fingerprint,
      snapshot: { ...snapshot, files }, expiresAt: new Date(now.getTime() + uploadLifetime) };
    await tx.insert(chartDirectUploads).values(next).onConflictDoUpdate({ target: chartDirectUploads.ownerId, set: next });
    return { id: next.id };
  });
  if (lease.receipt) return { mode: "published", result: await finishBrowserPublication(ctx, lease.receipt) } as const;
  const uniqueSources = new Map(sources.flatMap(source => source.key ? [[source.key, source] as const] : []));
  const missing = await forObjects([...uniqueSources], async ([key, { file, mime }]) => {
    await direct.claim(key);
    const existing = await store.head({ key, signal });
    if (!existing) return file;
    checkCanonical(existing, file, mime);
    return null;
  });
  const toSign = new Map(missing.flatMap(file => file ? [[file.sha256, file] as const] : []));
  const uploads = await forObjects([...toSign.values()], async ({ sha256, size }) => {
    const stage = { key: chartStagingKey(lease.id, sha256), sha256, size };
    if (await direct.verify(stage, signal)) return null;
    return { sha256, ...await direct.signPut(stage, signedLifetime) };
  });
  return { mode: "direct", sessionId: lease.id, uploads: uploads.filter(upload => upload !== null) } as const;
}

async function readPublicRange(
  store: NonNullable<StorageContext["publicCas"]>, key: string, start: number, end: number, signal: AbortSignal,
) {
  const object = await store.get({ key, range: { start, end }, signal });
  const length = end - start + 1;
  if (object.size !== length) {
    await object.body.cancel();
    throw new StorageUnavailableError();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  const reader = object.body.getReader();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.length > length - offset) throw new StorageUnavailableError();
      bytes.set(chunk.value, offset);
      offset += chunk.value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (offset !== bytes.length) throw new StorageUnavailableError();
  return bytes;
}

export async function completeDirectChart(ctx: StorageContext, ownerId: string, sessionId: string, requestSignal?: AbortSignal) {
  const deadline = AbortSignal.timeout(finalizationWindow);
  const signal = requestSignal ? AbortSignal.any([requestSignal, deadline]) : deadline;
  const { store, direct } = storeForDirectCharts(ctx);
  const [lease] = await ctx.db.select().from(chartDirectUploads).where(and(
    eq(chartDirectUploads.ownerId, ownerId), eq(chartDirectUploads.id, sessionId),
  ));
  if (!lease || lease.expiresAt.getTime() + finalizationWindow < Date.now()) {
    throw new StorageError(409, "UPLOAD_EXPIRED");
  }
  const { input, archiveSha256, files } = lease.snapshot;
  const { size, assets, sources } = chartFormat(() => describe(files));
  const byFile = new Map(sources.map(source => [source.file, source]));
  const verified = new Map<string, Promise<VerifiedChartStaging | null>>();
  const staged = (file: LooseFile) => {
    let result = verified.get(file.sha256);
    if (!result) {
      result = direct.verify({ key: chartStagingKey(lease.id, file.sha256), sha256: file.sha256, size: file.size }, signal);
      verified.set(file.sha256, result);
    }
    return result;
  };
  const release = () => ctx.db.delete(chartDirectUploads)
    .where(and(eq(chartDirectUploads.ownerId, ownerId), eq(chartDirectUploads.id, sessionId)));
  const cleanStaging = async () => {
    const cleanup = AbortSignal.timeout(4_000);
    await forObjects([...verified.values()], async promise => {
      try {
        const stagedObject = await promise;
        if (stagedObject) await direct.remove(stagedObject, cleanup);
      } catch { ctx.log.warn("chart_staging_cleanup_deferred"); }
    });
  };
  try {
    const result = await publishBrowserChart(ctx, ownerId, input, size, archiveSha256, JSON.stringify(files), async () => {
      const scratch = await mkdtemp(join(tmpdir(), "adxc-direct-chart-"));
      try {
        const objects = await forObjects(sources, async ({ file, key, mime }) => {
          if (!key) return { file, key, mime, stage: null };
          await direct.claim(key);
          const existing = await store.head({ key, signal });
          if (existing) {
            checkCanonical(existing, file, mime);
            return { file, key, mime, stage: null };
          }
          const stage = await staged(file);
          if (!stage) throw new StorageError(409, "UPLOAD_INCOMPLETE");
          return { file, key, mime, stage };
        });
        const uploadByFile = new Map(objects.map(object => [object.file, object]));
        const read = async (file: LooseFile, limit: number, start = 0) => {
          const object = uploadByFile.get(file);
          if (!object?.key || limit < 1 || start < 0 || start + limit > file.size) throw new StorageUnavailableError();
          const range = { start, end: start + limit - 1 };
          return object.stage ? direct.read(object.stage, range, signal)
            : readPublicRange(store, object.key, range.start, range.end, signal);
        };
        const maidata = await read(assets.maidata, assets.maidata.size);
        if (createHash("sha256").update(maidata).digest("hex") !== assets.maidata.sha256)
          throw new StorageUnavailableError();
        // Reuse the exact bytes for admission and the publication policy.
        const readAsset = (file: LooseFile, length: number, start = 0) =>
          file === assets.maidata ? Promise.resolve(maidata.subarray(start, start + length)) : read(file, length, start);
        await forObjects(objects, async ({ file }) => {
          // Existing canonical payloads already passed hashing. Their contents may have
          // been accepted by another feature, so validate them as chart files as well.
          const header = file.size ? await readAsset(file, Math.min(512, file.size)) : new Uint8Array();
          if (isNestedChartArchive(file.path, header)) throw new ChartImportError("CHART_ARCHIVE_UNSUPPORTED");
        });
        const { summary, cover } = await inspectLooseChartAssets(files, assets, scratch, readAsset, signal);
        assertNoOfficialChartNotation(maidata);
        const copyJobs = new Map(objects.flatMap(object => object.key && object.stage
          ? [[object.key, { file: object.file, mime: object.mime, stage: object.stage }] as const] : []));
        await forObjects([...copyJobs], async ([key, { file, mime, stage }]) =>
          checkCanonical(await direct.promote(stage, { key, mime, sourcePath: file.path }, signal), file, mime));
        const publicFiles: CasChartFile[] = sources.map(({ file, key }) => ({ ...file, key }));
        const preview: CasChartAsset[] = [];
        for (const [role, file] of [["maidata", assets.maidata], ["audio", assets.audio]] as const) {
          if (!file) continue;
          const { key, mime } = byFile.get(file)!;
          if (!key || key !== publicCasKey(file.sha256, mime)) throw new StorageUnavailableError();
          preview.push({ role, key, mime, sha256: file.sha256, size: file.size });
        }
        if (cover) {
          const sha256 = await sha256Blob(cover, signal);
          await allowChartCasDigests(ctx.db, [sha256]);
          const saved = await store.put({ body: cover, sha256, mime: "image/jpeg", signal });
          preview.push({ role: "cover", key: saved.key, mime: saved.mime, sha256, size: saved.size });
        }
        return { summary, manifest: verifiedCasManifest({
          format: 1, sourceKind: "loose", sourceSize: size, archiveSha256, files: publicFiles, preview,
        }) };
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
    }, signal);
    await release();
    await cleanStaging();
    return result;
  } catch (error) {
    if (error instanceof StorageError) {
      if (error.code === "CHART_OFFICIAL_NOTATION") {
        await release();
        await cleanStaging();
      } else if (error.status === 400) await release();
    }
    throw error;
  }
}

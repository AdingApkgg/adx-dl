import { createHash } from "node:crypto";
import { verifiedCasManifest, type CasChartManifest } from "../../src/server/charts/cas-manifest";
import { inspectLooseChartAssets, selectLooseChartAssets } from "../../src/server/charts/package-validation";
import { publicCasKey, publicCasMime, publicCasSourceKey, publicCasSourceMime, type PublicCasObject, type PublicCasStore } from "../../src/server/storage/public-cas";
import type { ChartImportSummary } from "../../src/shared/charts";

/** JSON snapshots only: timestamps are ISO strings, not Date instances. Extra JSON fields survive unchanged. */
export type SourceSuffixSnapshot = {
  chartId: string;
  versionId: string;
  chartDeletedAt: string | null;
  versionDeletedAt: string | null;
  casManifest: CasChartManifest | null;
  summary: ChartImportSummary;
};
type Copy = { sourceKey: string; sourcePath: string; key: string; sha256: string; size: number; mime: string };
export type SourceSuffixRepairPlan = {
  format: 1;
  before: SourceSuffixSnapshot;
  after: SourceSuffixSnapshot;
  copies: Copy[];
  digests: string[];
  planHash: string;
};
export type SourceSuffixRepairRepository = {
  /**
   * Use withStorageTransaction, lock parent chart then target version FOR UPDATE,
   * then load snapshot. Hold both locks through callback and commit. Missing rows
   * yield null. update must, in this SAME transaction and before flipping refs:
   * 1. recheck allowChartCasDigests(tx, plan.digests);
   * 2. pin distinct plan.copies[].sourceKey rows in public_cas_objects with
   *    retry_after='infinity' (claimed_until=now() on insert), so sweep cannot
   *    delete the now-unreferenced originals;
   * 3. update ONLY casManifest + summary, without publication/revision effects.
   * All steps must roll back together. Back up original claim rows separately
   * in the backup envelope; mutable claim rows do not belong in the snapshot.
   */
  withLockedVersion<T>(identity: { chartId: string; versionId: string }, run: (tx: {
    snapshot: SourceSuffixSnapshot | null;
    update(patch: { casManifest: CasChartManifest; summary: ChartImportSummary }): Promise<void>;
  }) => Promise<T>): Promise<T>;
};
type RepairStore = Pick<PublicCasStore, "get" | "head" | "put">;
type ReadOptions = { store: RepairStore; signal?: AbortSignal };
export type SourceSuffixRepairApplyOptions = ReadOptions & {
  repository: SourceSuffixRepairRepository;
  /** Must reject blocked digests; also recheck them in repository.update's transaction. */
  allowDigests(digests: string[]): Promise<void>;
  /** Must finish durable backup (e.g. remote 0600 file) or throw, before any PUT/update. */
  backup(input: { planHash: string; beforeJson: string; planJson: string }): Promise<void>;
};
export type SourceSuffixRepairResult = {
  status: "applied" | "already-applied";
  planHash: string;
  previous: SourceSuffixSnapshot;
  next: SourceSuffixSnapshot;
};

// JSONB object ordering is not meaningful; arrays, values and all unknown fields are.
function json(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
}
function hash(value: unknown): string { return createHash("sha256").update(json(value)).digest("hex"); }
function fail(code: string): never { throw new Error(`SOURCE_SUFFIX_REPAIR_${code}`); }
function live(snapshot: SourceSuffixSnapshot): boolean {
  return !!snapshot.chartId && !!snapshot.versionId && snapshot.chartDeletedAt === null && snapshot.versionDeletedAt === null;
}
function checkMetadata(object: { sha256: string; size: number; mime: string }, expected: { key: string; sha256: string; size: number; mime: string }) {
  if (object.sha256 !== expected.sha256 || object.size !== expected.size || object.mime.split(";", 1)[0] !== expected.mime.split(";", 1)[0]) fail("OBJECT_MISMATCH");
  if ("key" in object && object.key !== expected.key) fail("OBJECT_MISMATCH");
}

/** Whole-object hashing is bounded by the manifest size; inspector probes slice these verified bytes. */
async function readVerified(options: ReadOptions, expected: { key: string; sha256: string; size: number; mime: string }): Promise<Blob> {
  const { store, signal } = options;
  signal?.throwIfAborted();
  const object = await store.get({ key: expected.key, signal });
  const reader = object.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [], digest = createHash("sha256");
  let size = 0;
  try {
    checkMetadata(object, expected);
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > expected.size) fail("OBJECT_MISMATCH");
      digest.update(value);
      chunks.push(new Uint8Array(value));
    }
    if (size !== expected.size || digest.digest("hex") !== expected.sha256) fail("OBJECT_MISMATCH");
    return new Blob(chunks, { type: expected.mime });
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function preparation(options: ReadOptions) {
  const bodies = new Map<string, Promise<Blob>>();
  const read = (expected: { key: string; sha256: string; size: number; mime: string }) => {
    // Include all expected metadata: never let a duplicate key hide inconsistent evidence.
    const cacheKey = json({ key: expected.key, sha256: expected.sha256, size: expected.size, mime: expected.mime });
    let body = bodies.get(cacheKey);
    if (!body) { body = readVerified(options, expected); bodies.set(cacheKey, body); }
    return body;
  };
  const source = (file: CasChartManifest["files"][number]) => {
    if (!file.key) fail("SOURCE_MISSING");
    const mime = publicCasMime(file.key);
    if (!mime) fail("OBJECT_MISMATCH");
    return read({ key: file.key, sha256: file.sha256, size: file.size, mime });
  };
  const destination = async (expected: { key: string; sha256: string; size: number; mime: string }) => {
    const found = await options.store.head({ key: expected.key, signal: options.signal });
    if (!found) return false;
    checkMetadata(found, expected);
    await read(expected);
    return true;
  };
  return { read, source, destination };
}

/** Read-only, single-version preparation. No DB, PUT, deletion, cover rendering or ZIP reconstruction. */
export async function planSourceSuffixRepair(snapshot: SourceSuffixSnapshot, options: ReadOptions): Promise<SourceSuffixRepairPlan | null> {
  const before = structuredClone(snapshot);
  if (!live(before) || !before.casManifest) return null;
  const manifest = verifiedCasManifest(before.casManifest);
  const after = structuredClone(before), copies: Copy[] = [];
  const prepared = preparation(options);
  for (let index = 0; index < manifest.files.length; index++) {
    const file = manifest.files[index];
    if (file.key !== `${file.sha256}.bin`) continue;
    const key = publicCasSourceKey(file.sha256, file.path);
    if (key === file.key) continue;
    const copy = { sourceKey: file.key, sourcePath: file.path, key, sha256: file.sha256, size: file.size, mime: publicCasSourceMime(file.path) };
    await prepared.source(file);
    await prepared.destination(copy);
    copies.push(copy);
    after.casManifest!.files[index].key = key;
  }

  const assets = selectLooseChartAssets(manifest.files);
  const existing = manifest.preview.find(asset => asset.role === "audio");
  const existingSummary = before.summary.audio;
  if (Boolean(existing) !== Boolean(existingSummary)) fail("AUDIO_MISMATCH");
  if (existing || assets.audio) {
    const audio = assets.audio;
    if (!audio) fail("AUDIO_MISMATCH");
    const mime = publicCasSourceMime(audio.path);
    const preview = { role: "audio" as const, sha256: audio.sha256, size: audio.size, mime, key: publicCasKey(audio.sha256, mime) };
    if (existing) {
      if (!existingSummary || existing.key !== preview.key || existing.sha256 !== preview.sha256 || existing.size !== preview.size ||
          existing.mime !== preview.mime || existingSummary.mime !== preview.mime || existingSummary.size !== preview.size) fail("AUDIO_MISMATCH");
      // Unchanged audio is structural evidence, not a reason to download unrelated
      // objects or replace metadata/warnings. A copied source was verified above.
    } else {
      // Explicitly omit cover: the inspector must not render or touch the historical cover.
      // Its newly parsed maidata summary is discarded except for validated audio metadata.
      const { summary } = await inspectLooseChartAssets(manifest.files, { maidata: assets.maidata, audio }, "", async (file, length, offset = 0) => {
        if (!Number.isSafeInteger(length) || !Number.isSafeInteger(offset) || length < 0 || offset < 0 || offset + length > file.size) fail("READ_BOUNDS");
        return new Uint8Array(await (await prepared.source(file)).slice(offset, offset + length).arrayBuffer());
      }, options.signal);
      if (!summary.audio || summary.audio.mime !== mime || summary.audio.size !== audio.size) fail("AUDIO_MISMATCH");
      await prepared.destination(preview);
      after.casManifest!.preview.push(preview);
      after.summary.audio = summary.audio;
      after.summary.warnings = before.summary.warnings.filter(warning => warning.code !== "AUDIO_MISSING");
    }
  }
  verifiedCasManifest(after.casManifest!);
  if (json(before) === json(after)) return null;
  const digests = [...new Set([manifest.archiveSha256, ...manifest.files.map(file => file.sha256), ...after.casManifest!.preview.map(asset => asset.sha256)])].sort();
  const plan = { format: 1 as const, before, after, copies, digests };
  return { ...plan, planHash: hash(plan) };
}

/**
 * Apply one approved plan. PublicCasStore.put must retain its lock + head/create-only
 * semantics: never replace a destination, including one created after our HEAD.
 * New unreferenced objects may remain on stale/error; cleanup is deliberately absent.
 */
export async function applySourceSuffixRepair(approved: SourceSuffixRepairPlan, options: SourceSuffixRepairApplyOptions): Promise<SourceSuffixRepairResult> {
  if (typeof options.backup !== "function" || typeof options.allowDigests !== "function") fail("CALLBACK_REQUIRED");
  const plan = structuredClone(approved);
  const { planHash, ...payload } = plan;
  if (hash(payload) !== planHash) fail("PLAN_MISMATCH");
  // Re-derive the exact approved transformation and revalidate storage, not just its hash.
  const checked = await planSourceSuffixRepair(plan.before, options);
  if (!checked || json(checked) !== json(plan)) fail("PLAN_MISMATCH");
  await options.allowDigests([...plan.digests]);
  options.signal?.throwIfAborted();
  await options.backup({ planHash, beforeJson: JSON.stringify(plan.before), planJson: JSON.stringify(plan) });

  const prepared = preparation(options);
  const ensure = async (expected: { key: string; sha256: string; size: number; mime: string }, sourceKey: string, sourcePath?: string) => {
    if (await prepared.destination(expected)) return;
    const mime = publicCasMime(sourceKey);
    if (!mime) fail("OBJECT_MISMATCH");
    const body = await prepared.read({ key: sourceKey, sha256: expected.sha256, size: expected.size, mime });
    const saved: PublicCasObject = await options.store.put({ body, sha256: expected.sha256, mime: expected.mime, sourcePath, signal: options.signal });
    checkMetadata(saved, expected);
    // Returned metadata alone cannot prove that the destination contains the right bytes.
    if (!await prepared.destination(expected)) fail("DESTINATION_MISSING");
  };
  for (const copy of plan.copies) await ensure(copy, copy.sourceKey, copy.sourcePath);
  const oldAudio = plan.before.casManifest!.preview.find(asset => asset.role === "audio");
  const newAudio = plan.after.casManifest!.preview.find(asset => asset.role === "audio");
  if (!oldAudio && newAudio) {
    const source = selectLooseChartAssets(plan.before.casManifest!.files).audio;
    if (!source?.key) fail("SOURCE_MISSING");
    await ensure(newAudio, source.key);
  }
  options.signal?.throwIfAborted();
  return options.repository.withLockedVersion({ chartId: plan.before.chartId, versionId: plan.before.versionId }, async tx => {
    options.signal?.throwIfAborted();
    const current = tx.snapshot;
    if (!current || !live(current)) fail("STALE");
    const result = { planHash, previous: plan.before, next: plan.after };
    if (json(current) === json(plan.after)) return { status: "already-applied", ...result };
    if (json(current) !== json(plan.before)) fail("STALE");
    await tx.update({ casManifest: structuredClone(plan.after.casManifest!), summary: structuredClone(plan.after.summary) });
    return { status: "applied", ...result };
  });
}

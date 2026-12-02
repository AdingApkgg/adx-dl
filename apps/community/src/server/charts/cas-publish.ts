import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { chartPlainText, normalizeChartAliases, normalizeChartTags } from "@/shared/chart-metadata";
import { blobBlocks, chartModerations, chartPublications, chartPublicIds, chartVersions, charts, files, user } from "../db/schema";
import { recordPublicationEvent } from "../following/events";
import type { DbTransaction, StorageContext } from "../storage/contracts";
import { StorageError, StorageUnavailableError } from "../storage/errors";
import { withStorageTransaction } from "../storage/transactions";
import { lockUploadAccounting, storageTime } from "../storage/usage";
import { sha256Blob, stageCasChart } from "./cas-manifest";
import { ChartImportError } from "./errors";
import { awaitChartJournal, recordPermission } from "./publication-journal";
import { ownChart, publicationDto } from "./service";
import { chartUploadRule } from "./upload-rules";

type PublishInput = {
  draftId: string;
  chartId?: string;
  expectedRevision?: number;
  title: string;
  artist?: string;
  description?: string;
  credits?: string;
  tags?: string[];
  aliases?: string[];
  releaseNote?: string;
};

const maxArchiveSize = 64 * 1024 * 1024;
const conflict = () => new StorageError(409, "CHART_CHANGED");

function metadata(input: PublishInput) {
  try {
    const title = chartPlainText(input.title, 120).trim();
    if (!title) throw new RangeError("Empty title");
    return {
      title, artist: chartPlainText(input.artist ?? "", 120).trim(),
      description: chartPlainText(input.description ?? "", 2000),
      credits: chartPlainText(input.credits ?? "", 1000),
      tags: normalizeChartTags(input.tags ?? []),
      aliases: normalizeChartAliases(input.aliases ?? []),
    };
  } catch {
    throw new HTTPException(400, { message: "Invalid chart metadata" });
  }
}

export async function allowChartCasDigests(db: Pick<StorageContext["db"], "select"> | Pick<DbTransaction, "select">, hashes: string[]) {
  if ((await db.select({ sha: blobBlocks.sha256 }).from(blobBlocks).where(inArray(blobBlocks.sha256, hashes))).length)
    throw new StorageError(400, "HASH_BLOCKED");
}

async function repeatDraft(tx: DbTransaction, ownerId: string, draftId: string, fingerprint: string) {
  const [previous] = await tx.select({
    version: chartVersions, chart: charts, publicId: chartPublicIds.publicId,
  }).from(chartVersions)
    .innerJoin(charts, eq(charts.id, chartVersions.chartId))
    .innerJoin(chartPublicIds, eq(chartPublicIds.chartId, charts.id))
    .where(and(eq(chartVersions.browserDraftOwnerId, ownerId), eq(chartVersions.browserDraftId, draftId)));
  if (!previous) return null;
  if (previous.version.browserDraftFingerprint !== fingerprint ||
      previous.chart.ownerId !== ownerId || previous.chart.deletedAt) throw conflict();
  return { id: previous.chart.id, publicId: previous.publicId.toString(),
    revision: previous.chart.revision, sequence: previous.chart.publicationSequence };
}

async function checkOwner(tx: DbTransaction, ownerId: string, input: PublishInput, sourceSize: number) {
  const [account] = await tx.select({ status: user.status }).from(user).where(eq(user.id, ownerId));
  if (account?.status !== "active") throw new StorageError(403, "ACCOUNT_INACTIVE");
  const [usage] = await tx.select({
    size: sql<number>`coalesce(sum(coalesce((${chartVersions.casManifest}->>'sourceSize')::bigint, ${files.size}, 0)), 0)::float8`,
  }).from(charts).innerJoin(chartVersions, eq(chartVersions.id, charts.currentVersionId))
    .leftJoin(files, eq(files.id, chartVersions.sourceFileId))
    .where(and(eq(charts.ownerId, ownerId), isNull(charts.deletedAt), isNull(chartVersions.deletedAt),
      input.chartId ? sql`${charts.id} <> ${input.chartId}` : undefined));
  if (usage.size + sourceSize > chartUploadRule.quota) throw new StorageError(409, "QUOTA_EXCEEDED");
  if (!input.chartId) {
    const [result] = await tx.select({ count: sql<number>`count(*)::int` }).from(charts)
      .where(and(eq(charts.ownerId, ownerId), isNull(charts.deletedAt)));
    if (result.count >= 50) throw new StorageError(409, "CHART_DRAFT_LIMIT");
    return null;
  }
  const chart = await ownChart(tx, ownerId, input.chartId, false, true);
  if (chart.revision !== input.expectedRevision || chart.revision >= 2147483647) throw conflict();
  if ((await tx.select({ id: chartModerations.chartId }).from(chartModerations)
    .where(eq(chartModerations.chartId, chart.id))).length) throw new StorageError(409, "CHART_MODERATED");
  return chart;
}

export async function publishBrowserDraft(ctx: StorageContext, ownerId: string, input: PublishInput, archive: File, signal?: AbortSignal) {
  signal = signal ? AbortSignal.any([signal, AbortSignal.timeout(180_000)]) : AbortSignal.timeout(180_000);
  const store = ctx.publicCas;
  if (!store) throw new StorageUnavailableError();
  if (archive.size < 1 || archive.size > maxArchiveSize) throw new HTTPException(413, { message: "Chart archive too large" });
  const details = metadata(input);
  let releaseNote: string;
  try { releaseNote = chartPlainText(input.releaseNote ?? "", 1000); }
  catch { throw new HTTPException(400, { message: "Invalid release note" }); }
  const archiveSha256 = await sha256Blob(archive, signal);
  const fingerprint = createHash("sha256").update(JSON.stringify({
    archiveSha256, details, releaseNote, chartId: input.chartId, expectedRevision: input.expectedRevision,
  })).digest("hex");
  async function finish(result: { id: string; publicId: string; revision: number; sequence: number }) {
    await awaitChartJournal(ctx, result.sequence);
    return { id: result.id, publicId: result.publicId, revision: result.revision };
  }
  const previous = await withStorageTransaction(ctx.db, async tx => {
    const prior = await repeatDraft(tx, ownerId, input.draftId, fingerprint);
    if (prior) return prior;
    await checkOwner(tx, ownerId, input, archive.size);
    return null;
  });
  if (previous) return finish(previous);

  const directory = await mkdtemp(join(tmpdir(), "adxc-publish-"));
  try {
    const archivePath = join(directory, "upload");
    signal?.throwIfAborted();
    if (await Bun.write(archivePath, archive) !== archive.size) throw new StorageUnavailableError();
    const { summary, manifest } = await stageCasChart({
      archivePath, directory, archiveSha256, sourceSize: archive.size, store,
      allowDigests: hashes => allowChartCasDigests(ctx.db, hashes), signal,
    }).catch(error => {
      if (error instanceof ChartImportError) throw new StorageError(400, error.code);
      throw error;
    });
    const saved = await withStorageTransaction(ctx.db, async tx => {
      signal?.throwIfAborted();
      // Serialize a retry and competing edits before allocating an identity.
      await lockUploadAccounting(tx, ownerId);
      const prior = await repeatDraft(tx, ownerId, input.draftId, fingerprint);
      if (prior) return prior;
      const current = await checkOwner(tx, ownerId, input, archive.size);
      await allowChartCasDigests(tx, [manifest.archiveSha256, ...manifest.files.map(file => file.sha256),
        ...manifest.preview.map(asset => asset.sha256)]);
      const now = await storageTime(tx);
      const [chart] = current ? [current] : await tx.insert(charts).values({
        ownerId, ...details, createdAt: now, updatedAt: now,
      }).returning();
      const [previousPublication] = await tx.select().from(chartPublications)
        .where(eq(chartPublications.chartId, chart.id));
      const [last] = await tx.select({ ordinal: sql<number>`coalesce(max(${chartVersions.ordinal}), 0)::int` })
        .from(chartVersions).where(eq(chartVersions.chartId, chart.id));
      const [version] = await tx.insert(chartVersions).values({
        chartId: chart.id, ordinal: last.ordinal + 1, summary, releaseNote,
        maidataMd5Base64: summary.maidataMd5Base64,
        casManifest: manifest, browserDraftOwnerId: ownerId, browserDraftId: input.draftId,
        browserDraftFingerprint: fingerprint, createdAt: now,
      }).returning({ id: chartVersions.id });
      const revision = chart.revision + 1;
      await tx.insert(chartPublicIds).values({ chartId: chart.id }).onConflictDoNothing();
      const [identity] = await tx.select().from(chartPublicIds).where(eq(chartPublicIds.chartId, chart.id));
      const publication = {
        chartId: chart.id, versionId: version.id, ...details, releaseNote,
        publishedAt: previousPublication?.publishedAt ?? now, updatedAt: now,
      };
      await tx.insert(chartPublications).values(publication)
        .onConflictDoUpdate({ target: chartPublications.chartId, set: publication });
      await tx.update(chartVersions).set({ deletedAt: now }).where(and(eq(chartVersions.chartId, chart.id),
        isNull(chartVersions.deletedAt), sql`${chartVersions.id} <> ${version.id}`));
      const sequence = await recordPermission(tx, chart.id, revision, publicationDto(publication), now);
      await tx.update(charts).set({
        ...details, currentVersionId: version.id, revision, publicationSequence: sequence, updatedAt: now,
      }).where(eq(charts.id, chart.id));
      const eventSequence = await recordPublicationEvent(tx, chart.id, version.id, ownerId, now, sequence);
      return { id: chart.id, publicId: identity.publicId.toString(), revision,
        sequence: Math.max(sequence, eventSequence) };
    });
    const result = await finish(saved);
    try { await (await ctx.boss()).send("following.dispatch", {}, { singletonKey: "release-update" }); }
    catch { ctx.log.warn("following_dispatch_deferred"); }
    return result;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

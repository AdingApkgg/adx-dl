import { createHash } from "node:crypto";
import {downloadPlanInput,publicB2ZipUrl,type DownloadPlan} from "@/shared/downloads";
import type { ChartAssetRepresentation } from "./assets";
import { chartCasUrls, verifiedCasManifest } from "./cas-manifest";
import { publicCasUrl } from "../storage/public-cas";
import { recordPublicationEvent } from "../following/events";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { PublicChartSearchInput } from "@/shared/public-chart-search";
import type { PgSelect } from "drizzle-orm/pg-core";
import { HTTPException } from "hono/http-exception";
import type { PublicChartDto, PublicChartsPageDto } from "@/shared/charts";
import {
  blobs,
  blobBlocks,
  blobDerivatives,
  charts,
  chartModerations,
  chartPublicIds,
  chartVersions,
  chartPublications,
  derivedObjects,
  files,
  user,
  userPublicIds,
} from "../db/schema";
import type { ObjectRead, StorageContext } from "../storage/contracts";
import { StorageError, StorageUnavailableError } from "../storage/errors";
import { withStorageTransaction } from "../storage/transactions";
import { lockUploadAccounting, storageTime } from "../storage/usage";
import { isPublicChartId } from "@/shared/chart-public-id";
import { UUID_PATTERN } from "../uuid";
import { getChart, ownChart, publicationDto, verifyHistoricalSource } from "./service";
import { validateChartPreviewManifest, chartArtifactDataStart } from "./artifact";
import { CHART_PREVIEW_MIME } from "./recipe";
import { recordPermission, awaitChartJournal } from "./publication-journal";
import { assertNoOfficialChartNotation } from "./official-chart-policy";
import { selectLooseChartAssets } from "./package-validation";
const missing = () => new StorageError(404, "NOT_FOUND");
const invalid = () => new HTTPException(400, { message: "Invalid chart request" });
const maxMaidataBytes = 1024 * 1024;

async function readPublicationMaidata(
  load: () => Promise<ObjectRead>,
  asset: { size: number; sha256: string },
  objectSha256: string,
  signal: AbortSignal,
) {
  if (!Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > maxMaidataBytes)
    throw new StorageUnavailableError();
  try {
    signal.throwIfAborted();
    const object = await load();
    const reader = object.body.getReader();
    // Cancel a stalled stream on timeout even if its adapter has finished handling headers.
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      if (object.size !== asset.size || object.sha256 !== objectSha256) throw new StorageUnavailableError();
      const bytes = new Uint8Array(asset.size);
      let offset = 0;
      for (;;) {
        signal.throwIfAborted();
        const { value, done } = await reader.read();
        signal.throwIfAborted();
        if (done) break;
        if (value.byteLength > bytes.length - offset) throw new StorageUnavailableError();
        bytes.set(value, offset);
        offset += value.byteLength;
      }
      if (offset !== asset.size || createHash("sha256").update(bytes).digest("hex") !== asset.sha256)
        throw new StorageUnavailableError();
      return bytes;
    } finally {
      signal.removeEventListener("abort", cancel);
      cancel();
      reader.releaseLock();
    }
  } catch {
    throw new StorageUnavailableError();
  }
}

export async function publishChart(
  ctx: StorageContext,
  userId: string,
  id: string,
  input: { expectedRevision: number; versionId: string; confirmOriginalArchive: boolean },
) {
  if (
    input.confirmOriginalArchive !== true ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 1
  )
    throw invalid();
  if (!UUID_PATTERN.test(input.versionId)) throw missing();
  id = id.toLowerCase();
  const result = await withStorageTransaction(ctx.db, async (tx) => {
    await lockUploadAccounting(tx, userId);
    const chart = await ownChart(tx, userId, id, false, true);
    if ((await tx.select().from(chartModerations).where(eq(chartModerations.chartId, id))).length)
      throw new StorageError(409, "CHART_MODERATED");
    const [p] = await tx.select().from(chartPublications).where(eq(chartPublications.chartId, id));
    const [selectedVersion] = await tx.select().from(chartVersions).where(and(eq(chartVersions.id, input.versionId), eq(chartVersions.chartId, id), isNull(chartVersions.deletedAt)));
    if (!selectedVersion) throw missing();
    if (
      p?.versionId === input.versionId.toLowerCase() &&
      p.title === chart.title &&
      p.artist === chart.artist && p.description === chart.description && p.credits === chart.credits && JSON.stringify(p.tags) === JSON.stringify(chart.tags) && JSON.stringify(p.aliases) === JSON.stringify(chart.aliases) && p.releaseNote === selectedVersion.releaseNote
    )
      return { chart, sequence: chart.publicationSequence };
    if (chart.revision !== input.expectedRevision || chart.revision >= 2147483647)
      throw new StorageError(409, "CHART_CHANGED");
    const [version] = await tx
      .select()
      .from(chartVersions)
      .where(
        and(
          eq(chartVersions.id, input.versionId),
          eq(chartVersions.chartId, id),
          isNull(chartVersions.deletedAt),
        ),
      )
      .for("update");
    if (!version) throw missing();
    const signal = AbortSignal.timeout(10_000);
    let maidata: Uint8Array;
    if (version.casManifest) {
      const store = ctx.publicCas;
      if (!store) throw new StorageUnavailableError();
      const manifest = verifiedCasManifest(version.casManifest);
      const entries = new Map([...manifest.files, ...manifest.preview].flatMap(entry => entry.key ? [[entry.key, entry] as const] : []));
      for (const [key, entry] of entries) {
        const object = await store.head({ key, signal });
        if (object?.size !== entry.size || object.sha256 !== entry.sha256) throw new StorageUnavailableError();
      }
      try {
        const { maidata: asset } = selectLooseChartAssets(manifest.files);
        const key = asset.key;
        if (!key) throw new StorageUnavailableError();
        maidata = await readPublicationMaidata(() => store.get({ key, signal }), asset, asset.sha256, signal);
      } catch {
        throw new StorageUnavailableError();
      }
    } else {
      const source = await verifyHistoricalSource(tx, userId, version);
      if (source.file.size !== source.blob.size || source.blob.detectedMime !== "application/zip")
        throw new StorageError(409, "CHART_FILE_NOT_READY");
      try {
        const [original, preview] = await Promise.all([
          ctx.driver.head({ bucket: "original", key: source.blob.key, signal }),
          ctx.driver.head({ bucket: "derived", key: source.output.key, signal }),
        ]);
        if (
          !original ||
          original.size !== source.blob.size ||
          original.sha256 !== source.blob.sha256 ||
          original.mime !== "application/zip" ||
          !preview ||
          preview.size !== source.output.size ||
          preview.sha256 !== source.output.outputSha256 ||
          preview.mime !== source.output.mime
        )
          throw new StorageUnavailableError();
        const manifest = validateChartPreviewManifest(source.output.properties.chartPreview, source.output.size);
        const asset = manifest.assets.find(asset => asset.role === "maidata");
        if (!asset) throw new StorageUnavailableError();
        const start = chartArtifactDataStart(manifest) + asset.offset;
        maidata = await readPublicationMaidata(() => ctx.driver.get({
          bucket: "derived", key: source.output.key, range: { start, end: start + asset.size - 1 }, signal,
        }), asset, source.output.outputSha256, signal);
      } catch {
        throw new StorageUnavailableError();
      }
    }
    assertNoOfficialChartNotation(maidata);
    // The locked chart serializes its first publication; no private operation allocates a number.
    if (!(await tx.select().from(chartPublicIds).where(eq(chartPublicIds.chartId, id))).length)
      await tx.insert(chartPublicIds).values({ chartId: id });
    const now = await storageTime(tx);
    const value = {
      chartId: id,
      versionId: version.id,
      title: chart.title,
      artist: chart.artist,
      description: chart.description, credits: chart.credits, tags: chart.tags, aliases: chart.aliases, releaseNote: version.releaseNote,
      publishedAt: p?.publishedAt ?? now,
      updatedAt: now,
    };
    await tx
      .insert(chartPublications)
      .values(value)
      .onConflictDoUpdate({ target: chartPublications.chartId, set: value });
    const sequence = await recordPermission(tx, id, chart.revision + 1, publicationDto(value), now);
    const [saved] = await tx
      .update(charts)
      .set({ revision: chart.revision + 1, updatedAt: now, publicationSequence: sequence })
      .where(eq(charts.id, id))
      .returning();
    const eventSequence = await recordPublicationEvent(tx, id, version.id, userId, now, sequence);
    return { chart: saved, sequence: Math.max(sequence,eventSequence),newEvent:eventSequence>sequence };
  });
  await awaitChartJournal(ctx, result.sequence, { yieldToBackup: true });
  if("newEvent" in result && result.newEvent) {
    try { await (await ctx.boss()).send("following.dispatch",{}, {singletonKey:"release-update"}); }
    catch { ctx.log.warn("following_dispatch_deferred"); }
  }
  return getChart(ctx, userId, id);
}
export async function withdrawChart(
  ctx: StorageContext,
  userId: string,
  id: string,
  expectedRevision: number,
) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw invalid();
  id = id.toLowerCase();
  const result = await withStorageTransaction(ctx.db, async (tx) => {
    await lockUploadAccounting(tx, userId);
    const chart = await ownChart(tx, userId, id, false, true);
    const [p] = await tx.select().from(chartPublications).where(eq(chartPublications.chartId, id));
    if (!p) return { chart, sequence: chart.publicationSequence };
    if (chart.revision !== expectedRevision || chart.revision >= 2147483647)
      throw new StorageError(409, "CHART_CHANGED");
    const now = await storageTime(tx);
    await tx.delete(chartPublications).where(eq(chartPublications.chartId, id));
    const sequence = await recordPermission(tx, id, chart.revision + 1, null, now);
    const [saved] = await tx
      .update(charts)
      .set({ revision: chart.revision + 1, updatedAt: now, publicationSequence: sequence })
      .where(eq(charts.id, id))
      .returning();
    return { chart: saved, sequence };
  });
  await awaitChartJournal(ctx, result.sequence);
  return getChart(ctx, userId, id);
}
// One authorization query for each request, including validators and HEAD. No File permission is changed.
export function publicChartQuery(ctx: StorageContext) {
  return publicChartVisibilityQuery(ctx.db.select({
      chart: charts,
      publicId: chartPublicIds.publicId,
      p: chartPublications,
      v: chartVersions,
      file: files,
      blob: blobs,
      recipe: blobDerivatives,
      output: derivedObjects,
      authorId: user.id,
      authorPublicId: sql<bigint | null>`case when ${userPublicIds.journalSequence} <=
        (select exported_sequence from storage_journal_progress where id='global')
        then ${userPublicIds.publicId} else null end`,
      authorName: user.name,
      authorImage: user.image,
    }).from(chartPublications).$dynamic());
}
export function publicChartVisibilityQuery<T extends PgSelect>(selection: T) {
  return selection
    .innerJoin(charts, eq(charts.id, chartPublications.chartId))
    .innerJoin(chartPublicIds, eq(chartPublicIds.chartId, charts.id))
    .leftJoin(user, eq(user.id, charts.ownerId))
    .leftJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .innerJoin(
      chartVersions,
      and(eq(chartVersions.id, chartPublications.versionId), eq(chartVersions.chartId, charts.id)),
    )
    .leftJoin(files, eq(files.id, chartVersions.sourceFileId))
    .leftJoin(blobs, eq(blobs.id, files.blobId))
    .leftJoin(
      blobDerivatives,
      and(
        eq(blobDerivatives.id, chartVersions.previewDerivativeId),
        eq(blobDerivatives.sourceBlobId, blobs.id),
      ),
    )
    // Match derived_objects_public_chart_integrity_idx on the object side of the join.
    // Shared previews can be validated once, while native CAS charts need no legacy object.
    .leftJoin(
      derivedObjects,
      and(
        eq(derivedObjects.id, blobDerivatives.derivedObjectId),
        eq(derivedObjects.mime, CHART_PREVIEW_MIME),
        sql`adxc_manifest_valid(${derivedObjects.properties}->'chartPreview', ${derivedObjects.size}, ${derivedObjects.properties}->'chartPreview'->'summary'->>'maidataMd5Base64')`,
      ),
    );
}
function nativeCasChartAllowed() {
  return and(
    sql`${chartVersions.casManifest} is not null`,
    sql`not exists (
      select 1 from ${blobBlocks} blocked where blocked.sha256 = ${chartVersions.casManifest}->>'archiveSha256'
        or exists (select 1 from jsonb_array_elements(${chartVersions.casManifest}->'files') f where f->>'sha256'=blocked.sha256)
        or exists (select 1 from jsonb_array_elements(${chartVersions.casManifest}->'preview') f where f->>'sha256'=blocked.sha256)
    )`,
  );
}

function publicChartCurrent() {
  return and(
    isNull(charts.deletedAt), isNull(chartVersions.deletedAt),
    sql`not exists(select 1 from ${chartModerations} where chart_id=${charts.id})`,
    or(isNull(charts.ownerId), eq(user.status, "active")),
    sql`${charts.publicationSequence}<=(select exported_sequence from storage_journal_progress where id='global')`,
  );
}

export function publicCasChartAllowed() {
  return and(publicChartCurrent(), nativeCasChartAllowed());
}

export function publicChartAllowed() {
  const legacy = and(
    isNull(chartVersions.casManifest),
    sql`${derivedObjects.properties}->'chartPreview'->'summary'->>'maidataMd5Base64'=${chartVersions.maidataMd5Base64}`,
    sql`${chartVersions.summary}=${derivedObjects.properties}->'chartPreview'->'summary'`,
    isNull(files.deletedAt), eq(files.state, "ready"), eq(files.purpose, "chart-source"),
    eq(blobs.state, "ready"), eq(blobDerivatives.state, "ready"), eq(blobDerivatives.recipe, "chart-preview-v1"),
    eq(derivedObjects.state, "ready"),
    sql`${files.size}=${blobs.size}`,
    sql`${blobDerivatives.recipeBuild} is not null`,
    sql`${files.ownerId} is not distinct from ${charts.ownerId}`,
    sql`not exists(select 1 from ${blobBlocks} where sha256 in (${blobs.sha256},${derivedObjects.outputSha256}))`,
  );
  return and(publicChartCurrent(), or(nativeCasChartAllowed(), legacy));
}
type Row = Awaited<ReturnType<typeof publicChartQuery>>[number];
export function publicChartDto(r: Row): PublicChartDto {
  return {
    id: r.chart.id,
    publicId: r.publicId.toString(),
    ...publicationDto(r.p),
    ordinal: r.v.ordinal,
    summary: r.v.summary,
    sourceSize: r.v.casManifest?.sourceSize ?? r.file?.size ?? 0,
    ...(r.v.casManifest ? { casDownload: true as const } : {}),
    author: r.authorId && r.authorPublicId ? { id: r.authorId, publicId: r.authorPublicId?.toString() ?? null, name: r.authorName!, image: r.authorImage } : null,
  };
}
async function resolved(ctx: StorageContext, id: string) {
  const identity = UUID_PATTERN.test(id) ? eq(charts.id, id.toLowerCase())
    : isPublicChartId(id) ? eq(chartPublicIds.publicId, BigInt(id)) : null;
  if (!identity) throw missing();
  const [r] = await publicChartQuery(ctx).where(and(publicChartAllowed(), identity));
  if (!r) throw missing();
  if (r.v.casManifest) return { r, m: null, cas: verifiedCasManifest(r.v.casManifest) } as const;
  try {
    if (!r.output) throw missing();
    const m = validateChartPreviewManifest(r.output.properties.chartPreview, r.output.size);
    if (m.summary.maidataMd5Base64 !== r.v.maidataMd5Base64) throw missing();
    return { r, m, cas: null } as const;
  } catch {
    throw missing();
  }
}
export async function getPublicChart(ctx: StorageContext, id: string) {
  return publicChartDto((await resolved(ctx, id)).r);
}
/** One bounded authorization query for private collections; unavailable IDs never expose old snapshots. */
export async function getPublicChartsByIds(ctx: StorageContext, ids: readonly string[]): Promise<PublicChartDto[]> {
  if (ids.length > 200 || ids.some(id => !UUID_PATTERN.test(id))) throw invalid();
  if (!ids.length) return [];
  return (await publicChartQuery(ctx).where(and(publicChartAllowed(), inArray(charts.id, [...ids])))).map(publicChartDto);
}
export async function listPublicCharts(
  ctx: StorageContext,
  input: { limit?: number; cursor?: string } & PublicChartSearchInput = {},
): Promise<PublicChartsPageDto> {
  const {catalogPublic}=await import('../discovery/search');
  return catalogPublic(ctx,input);
}
export async function resolvePublicChartAsset(
  ctx: StorageContext,
  id: string,
  versionId: string,
  role: string,
): Promise<ChartAssetRepresentation | { cdnUrl: string }> {
  const { r, m, cas } = await resolved(ctx, id);
  if (r.v.id !== versionId.toLowerCase()) throw missing();
  if (cas) {
    const asset = cas.preview.find(asset => asset.role === role);
    if (!asset) throw missing();
    return { cdnUrl: publicCasUrl(asset.key) } as const;
  }
  if (!m || !r.output) throw missing();
  const a = m.assets.find((a) => a.role === role);
  if (!a) throw missing();
  return {
    key: r.output.key,
    artifactSize: r.output.size,
    artifactSha256: r.output.outputSha256,
    artifactMime: r.output.mime,
    start: chartArtifactDataStart(m) + a.offset,
    size: a.size,
    mime: a.mime,
    sha256: a.sha256,
  };
}
export async function resolvePublicChartDownload(ctx: StorageContext, id: string, expectedVersion?: string) {
  if(expectedVersion!==undefined&&!UUID_PATTERN.test(expectedVersion))throw invalid();
  const { r, cas } = await resolved(ctx, id);
  if(expectedVersion!==undefined&&r.p.versionId!==expectedVersion)throw new StorageError(409,"CHART_VERSION_CHANGED");
  if (cas) throw new StorageError(410, "NOT_FOUND");
  if (!r.blob) throw missing();
  return {
    bucket: "original" as const,
    key: r.blob.key,
    size: r.blob.size,
    mime: "application/zip",
    sha256: r.blob.sha256,
    name: `${r.p.title}-${r.chart.id}.zip`,
  };
}

/** Suggestions aggregate only authorized current snapshots, with a bounded response. */
export async function suggestPublicChartTags(ctx: StorageContext, input = "") {
  if (input.length > 40 || [...input].length > 20 || /[\p{Cc}\p{Cf}]/u.test(input)) throw invalid();
  const prefix = input.normalize("NFKC").trim().replace(/[A-Z]/g, letter => letter.toLowerCase());
  if ([...prefix].length > 20) throw invalid();
  const visible = publicChartVisibilityQuery(ctx.db.select({ tags: chartPublications.tags }).from(chartPublications).$dynamic()).where(publicChartAllowed()).as("visible_tag_charts");
  const key = sql<string>`tag.value->>'key'`, label = sql<string>`min(tag.value->>'label')`;
  return ctx.db.select({ key, label, count: sql<number>`count(*)::integer` }).from(visible)
    .innerJoin(sql`lateral jsonb_array_elements(${visible.tags}) as tag(value)`, sql`true`)
    .where(sql`strpos(${key},${prefix})>0`).groupBy(key)
    .orderBy(sql`count(*) desc`, key).limit(20);
}
export async function relatedPublicCharts(ctx: StorageContext, id: string): Promise<PublicChartDto[]> {
  const target = await getPublicChart(ctx, id);
  if (!target.tags.length) return [];
  // Resolve the source again in the same authorization query, so withdrawal cannot turn
  // an inaccessible source into a tag-discovery oracle between requests.
  const source = publicChartVisibilityQuery(ctx.db.select({ tags: chartPublications.tags }).from(chartPublications).$dynamic()).where(and(publicChartAllowed(), eq(charts.id, target.id))).as("related_source");
  const score = sql<number>`(select count(*)::integer from jsonb_array_elements(${chartPublications.tags}) tag
    where tag->>'key' in (select source_tag->>'key' from ${source}, jsonb_array_elements(${source.tags}) source_tag))`;
  return (await publicChartQuery(ctx).where(and(publicChartAllowed(), sql`${charts.id}<>${target.id}`, sql`${score}>0`))
    .orderBy(desc(score), desc(chartPublications.updatedAt), desc(charts.id)).limit(6)).map(publicChartDto);
}

/** One bounded current authorization query; no object keys or stale file-version path is returned. */
export async function createPublicDownloadPlan(
  ctx: StorageContext,
  publicIds: string[],
  verifiedArchives?: ReadonlySet<string>,
): Promise<DownloadPlan> {
  const parsed = downloadPlanInput.safeParse({ publicIds });
  if (!parsed.success) throw invalid();
  const results = await publicChartQuery(ctx).where(
    and(publicChartAllowed(), inArray(chartPublicIds.publicId, publicIds.map(BigInt))),
  );
  const byNumber = new Map(results.map(row => [row.publicId.toString(), row]));
  const items = publicIds.map(publicId => {
    const row = byNumber.get(publicId);
    if (!row) throw missing();
    const versionId = row.p.versionId;
    const url = `/api/v1/charts/${publicId}/download?expectedVersion=${versionId}`;
    if (row.v.casManifest) {
      const manifest = verifiedCasManifest(row.v.casManifest);
      return {
        publicId, versionId, size: manifest.sourceSize, sha256: manifest.archiveSha256,
        url, files: chartCasUrls(manifest),
      };
    }
    if (!row.output || !row.blob) throw missing();
    const preview = validateChartPreviewManifest(row.output.properties.chartPreview, row.output.size);
    if (preview.summary.maidataMd5Base64 !== row.v.maidataMd5Base64) throw missing();
    const { sha256, size } = row.blob;
    return {
      publicId, versionId, size, sha256, url,
      ...(verifiedArchives?.has(sha256) ? { cdnUrl: publicB2ZipUrl(sha256) } : {}),
    };
  });
  return { items, totalBytes: items.reduce((size, item) => size + item.size, 0) };
}

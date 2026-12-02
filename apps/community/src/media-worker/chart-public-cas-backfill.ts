import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { and, asc, eq, inArray } from "drizzle-orm";
import { isPublicChartId } from "@/shared/chart-public-id";
import { stageCasChart, verifiedCasManifest, type CasChartManifest } from "../server/charts/cas-manifest";
import { allowChartCasDigests } from "../server/charts/cas-publish";
import { publicChartAllowed, publicChartQuery } from "../server/charts/publication";
import { chartPublicIds, charts, chartVersions } from "../server/db/schema";
import type { StorageContext } from "../server/storage/contracts";
import { StorageError, StorageUnavailableError } from "../server/storage/errors";
import { withStorageTransaction } from "../server/storage/transactions";
import { assertStorageNamespace } from "../worker/storage-delete";
import { copyVerified } from "./avatar";

export async function backfillPublicChartCas(ctx: StorageContext, publicIds: string[]) {
  const store = ctx.publicCas;
  if (!store) throw new StorageUnavailableError();
  if (!publicIds.length || publicIds.length > 5 || !publicIds.every(isPublicChartId) ||
    new Set(publicIds).size !== publicIds.length) throw new TypeError("Specify distinct public chart IDs");
  const ids = publicIds.map(BigInt);
  const where = and(publicChartAllowed(), inArray(chartPublicIds.publicId, ids));
  const rows = await publicChartQuery(ctx).where(where).orderBy(asc(chartPublicIds.publicId));
  if (rows.length !== ids.length) throw new StorageError(404, "NOT_FOUND");

  const staged: { row: (typeof rows)[number]; manifest: CasChartManifest }[] = [];
  for (const row of rows) {
    if (row.v.casManifest) {
      const manifest = verifiedCasManifest(row.v.casManifest);
      for (const entry of [...manifest.files, ...manifest.preview]) {
        if (!entry.key) continue;
        const object = await store.head({ key: entry.key });
        if (object?.size !== entry.size || object.sha256 !== entry.sha256) throw new StorageUnavailableError();
      }
      continue;
    }
    const source = row.blob;
    if (!source) throw new StorageUnavailableError();
    await withStorageTransaction(ctx.db, tx => assertStorageNamespace(tx, ctx, source.policyId, "original"));
    const directory = await mkdtemp(join(ctx.config.tempDir, "public-chart-cas-"));
    const signal = AbortSignal.timeout(120_000);
    try {
      const archivePath = join(directory, "source");
      await copyVerified(ctx, "original", source.key, archivePath, source.size, source.sha256, signal);
      const result = await stageCasChart({
        archivePath, directory, sourceSize: source.size, archiveSha256: source.sha256, store, signal,
        allowDigests: hashes => allowChartCasDigests(ctx.db, hashes),
      });
      if (result.summary.maidataMd5Base64 !== row.v.maidataMd5Base64)
        throw new StorageUnavailableError();
      staged.push({ row, manifest: result.manifest });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  await withStorageTransaction(ctx.db, async tx => {
    for (const { row } of staged)
      await tx.select({ id: charts.id }).from(charts).where(eq(charts.id, row.chart.id)).for("update");
    const current = new Map((await publicChartQuery({ ...ctx, db: tx }).where(where))
      .map(row => [row.chart.id, row]));
    if (current.size !== ids.length) throw new StorageError(409, "CHART_CHANGED");
    for (const { row, manifest } of staged) {
      const selected = current.get(row.chart.id);
      if (!selected || selected.v.id !== row.v.id || selected.chart.revision !== row.chart.revision ||
        selected.v.casManifest || selected.blob?.sha256 !== manifest.archiveSha256)
        throw new StorageError(409, "CHART_CHANGED");
      await allowChartCasDigests(tx, [manifest.archiveSha256, ...manifest.files.map(file => file.sha256),
        ...manifest.preview.map(asset => asset.sha256)]);
      await tx.update(chartVersions).set({ casManifest: manifest }).where(eq(chartVersions.id, row.v.id));
    }
  });
  return { verified: rows.length, migrated: staged.length };
}

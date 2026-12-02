import { and, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { DEFAULT_CHART_QUOTA_BYTES } from "@/shared/charts";
import type { StoragePurpose } from "@/shared/storage";
import { charts, chartVersions, files, uploadSessions } from "../db/schema";
import type { DbTransaction } from "../storage/contracts";

export const chartUploadRule = {
  purpose: "chart-source", minSize: 1, maxSize: 67_108_864,
  quota: DEFAULT_CHART_QUOTA_BYTES, partSize: 1_048_576,
  allowedMime: ["application/zip"], recipe: "chart-preview-v1",
  maxPixels: 16_000_000, maxDimension: 8192,
  maxOutputSize: 50_331_648, outputMime: "application/vnd.astrodx.chart-preview",
} as const;

export function chartQuotaOverride(userId: string | SQL) {
  return sql`(select quota_bytes from chart_upload_quotas where user_id = ${userId})`;
}

export async function chartQuota(tx: DbTransaction, userId: string): Promise<number> {
  const result = await tx.execute<{ quota: number }>(sql`
    select coalesce(${chartQuotaOverride(userId)}, ${DEFAULT_CHART_QUOTA_BYTES})::float8 as quota`);
  return result.rows[0].quota;
}

// A CAS manifest retains the uploaded package size, even when the original archive is gone.
export function currentChartSize() {
  return sql`coalesce((${chartVersions.casManifest}->>'sourceSize')::bigint, ${files.size}, 0)`;
}

export async function currentChartUsage(tx: DbTransaction, userId: string, replacingChartId?: string) {
  const [row] = await tx.select({ bytes: sql<number>`coalesce(sum(${currentChartSize()}), 0)::float8` })
    .from(charts).innerJoin(chartVersions, eq(chartVersions.id, charts.currentVersionId))
    .leftJoin(files, eq(files.id, chartVersions.sourceFileId))
    .where(and(eq(charts.ownerId, userId), isNull(charts.deletedAt), isNull(chartVersions.deletedAt),
      replacingChartId ? ne(charts.id, replacingChartId) : undefined));
  return row.bytes;
}

export async function chartUsage(tx: DbTransaction, userId: string, publicCas: boolean) {
  const usage = publicCas ? { usedBytes: await currentChartUsage(tx, userId), reservedBytes: 0 }
    : await usageByPurpose(tx, userId, "chart-source");
  return { ...usage, quotaBytes: await chartQuota(tx, userId) };
}

/** Caller owns the user/usage lock. Logical originals and live reservations are separate. */
export async function usageByPurpose(tx: DbTransaction, userId: string, purpose: StoragePurpose) {
  const [used] = await tx.select({ bytes: sql<string>`coalesce(sum(${files.size}),0)` })
    .from(files).where(and(eq(files.ownerId,userId),eq(files.purpose,purpose),
      eq(files.state,"ready"),isNull(files.deletedAt)));
  const [reserved] = await tx.select({ bytes: sql<string>`coalesce(sum(${uploadSessions.reservedBytes}),0)` })
    .from(uploadSessions).where(and(eq(uploadSessions.ownerId,userId),eq(uploadSessions.purpose,purpose)));
  return { usedBytes: Number(used.bytes), reservedBytes: Number(reserved.bytes) };
}

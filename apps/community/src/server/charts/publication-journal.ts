import { permissionFact } from "@/shared/chart-journal";
import { eq, sql } from "drizzle-orm";
import type { ChartPublicationDto } from "@/shared/charts";
import { chartModerations, chartPublicIds, storageJournalProgress, storageTombstones } from "../db/schema";
import type { StorageContext, DbTransaction } from "../storage/contracts";
import { StorageError, StorageUnavailableError } from "../storage/errors";
import { activeStorageMaintenance } from "../storage/maintenance";
import { STORAGE_JOURNAL_QUEUE } from "../jobs/queues";
export async function recordPermission(
  tx: DbTransaction,
  chartId: string,
  revision: number,
  publication: ChartPublicationDto | null,
  createdAt: Date,
  userId?: string,
) {
  const [identity] = await tx.select().from(chartPublicIds).where(eq(chartPublicIds.chartId, chartId));
  const [moderation] = await tx.select().from(chartModerations).where(eq(chartModerations.chartId, chartId));
  const payload = permissionFact.parse({ version: 2, chartId, revision, publication,
    ...(moderation ? { moderation: { revision: moderation.revision, actorId: moderation.actorId, actorPublicId: moderation.actorPublicId.toString(),
      reason: moderation.reason, createdAt: moderation.createdAt.toISOString(), publication: moderation.publication, author: moderation.author } } : {}),
    ...(identity ? { publicId: identity.publicId.toString() } : {}) });
  const [r] = await tx
    .insert(storageTombstones)
    .values({
      kind: "chart_permission",
      userId,
      payload,
      createdAt,
    })
    .returning({ sequence: storageTombstones.sequence });
  return r.sequence;
}
export type JournalBarrierContext = Pick<StorageContext, "db" | "boss" | "exportChartJournal">;

/** Exact fact already committed; never run an exporter while holding the shared maintenance lock. */
export async function awaitChartJournal(ctx: JournalBarrierContext, sequence: number, options?: { yieldToBackup: boolean }) {
  if (!sequence) return;
  try {
    const exported = async () => {
      const [p] = await ctx.db
        .select({
          exportedSequence: storageJournalProgress.exportedSequence,
          chainHash: storageJournalProgress.chainHash,
          exportedAt: storageJournalProgress.exportedAt,
          paused: options?.yieldToBackup ? activeStorageMaintenance : sql<boolean>`false`,
        })
        .from(storageJournalProgress)
        .where(eq(storageJournalProgress.id, "global"));
      if (p && p.exportedSequence >= sequence && p.chainHash && p.exportedAt) return true;
      // A backup waiting for this handler to drain will export the committed
      // fact itself. Release the handler without claiming publication succeeded.
      if (p?.paused) throw new StorageError(503, "STORAGE_MAINTENANCE");
      return false;
    };
    if (await exported()) return;
    if (ctx.exportChartJournal) await ctx.exportChartJournal();
    else
      await (await ctx.boss()).send(STORAGE_JOURNAL_QUEUE, {}, { singletonKey: "chart-barrier" });
    const deadline = Date.now() + 10000;
    do {
      if (await exported()) return;
      if (ctx.exportChartJournal) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
  } catch (error) {
    if (options?.yieldToBackup && error instanceof StorageError && error.code === "STORAGE_MAINTENANCE") throw error;
    throw new StorageUnavailableError();
  }
  throw new StorageUnavailableError();
}

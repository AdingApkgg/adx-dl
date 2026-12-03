import { desc, eq, isNotNull, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { HTTPException } from "hono/http-exception";
import type { Db } from "../db/client";
import { chatReports, user, userPublicIds } from "../db/schema";
import { withStorageTransaction } from "../storage/transactions";

const reporter = alias(userPublicIds, "chat_reporter_public_id");
const reported = alias(userPublicIds, "chat_reported_public_id");
type Resolution = NonNullable<typeof chatReports.$inferSelect.resolution>;

const fields = {
  id: chatReports.id,
  reporterPublicId: reporter.publicId,
  reportedPublicId: reported.publicId,
  createdAt: chatReports.createdAt,
  resolvedAt: chatReports.resolvedAt,
};

function summary(row: { id: string; reporterPublicId: bigint | null; reportedPublicId: bigint | null; createdAt: Date; resolvedAt: Date | null }) {
  return {
    id: row.id, reporterPublicId: row.reporterPublicId?.toString() ?? null, reportedPublicId: row.reportedPublicId?.toString() ?? null,
    createdAt: row.createdAt.toISOString(), status: row.resolvedAt ? "resolved" as const : "pending" as const,
  };
}

export async function listChatReports(db: Db, status: "pending" | "resolved") {
  const rows = await db.select(fields).from(chatReports)
    .leftJoin(reporter, eq(reporter.userId, chatReports.reporterId))
    .leftJoin(reported, eq(reported.userId, chatReports.reportedUserId))
    .where(status === "pending" ? isNull(chatReports.resolvedAt) : isNotNull(chatReports.resolvedAt))
    .orderBy(desc(chatReports.createdAt), desc(chatReports.id)).limit(50);
  return rows.map(summary);
}

export async function readChatReport(db: Db, id: string) {
  const [row] = await db.select({ ...fields, reason: chatReports.reason, evidenceText: chatReports.evidenceText,
    messageCreatedAt: chatReports.messageCreatedAt, resolution: chatReports.resolution }).from(chatReports)
    .leftJoin(reporter, eq(reporter.userId, chatReports.reporterId))
    .leftJoin(reported, eq(reported.userId, chatReports.reportedUserId))
    .where(eq(chatReports.id, id));
  if (!row) throw new HTTPException(404);
  return { ...summary(row), reason: row.reason, evidenceText: row.evidenceText, messageCreatedAt: row.messageCreatedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null, resolution: row.resolution };
}

export async function resolveChatReport(db: Db, actor: string, id: string, resolution: Resolution) {
  await withStorageTransaction(db, async tx => {
    const [admin] = await tx.select({ status: user.status }).from(user).where(eq(user.id, actor)).for("update");
    if (admin?.status !== "active") throw new HTTPException(403);
    const [row] = await tx.select({ resolution: chatReports.resolution }).from(chatReports).where(eq(chatReports.id, id)).for("update");
    if (!row) throw new HTTPException(404);
    if (row.resolution === resolution) return;
    if (row.resolution) throw new HTTPException(409);
    await tx.update(chatReports).set({ resolution, resolvedAt: new Date(), resolvedBy: actor }).where(eq(chatReports.id, id));
  });
}

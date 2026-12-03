import { and, eq, sql, type SQL } from "drizzle-orm";
import type { PublicChartDto } from "@/shared/charts";
import type { ChartFeedbackItem, ChartFeedbackNotice, ChartFeedbackStatus, ChartFeedbackUpdate } from "@/shared/discussions";
import { getPublicChartsByIds, publicChartAllowed, publicChartVisibilityQuery } from "../charts/publication";
import { chartFeedback, chartPublications, charts, discussionOutbox } from "../db/schema";
import { requireActiveSocialUser } from "../services/social-page";
import type { StorageContext } from "../storage/contracts";
import { storageTime } from "../storage/usage";
import { conflict, exported, feedbackState, messageDto, missing, page, rows, visible, withSocialUser, type FeedbackStateRow, type Handle, type MessageRow } from "./core";

type FeedbackWorkRow = MessageRow & FeedbackStateRow & {
 chart_id: string; version_id: string; author_id: string;
 chart_public_id: string; chart_title: string; source_version_number: number;
 current_version_id: string; current_version_number: number; feedback_updated_at: Date | string;
};

const feedbackWorkFields = sql`m.*,f.kind feedback_kind,f.status feedback_status,f.revision feedback_revision,
 f.updated_at feedback_updated_at,f.fix_version_id,fix.ordinal fix_version_number,
 p.title chart_title,i.public_id::text chart_public_id,source.ordinal source_version_number,
 p.version_id current_version_id,current_version.ordinal current_version_number`;
const feedbackWorkTables = sql`from chart_feedback f
 join discussion_messages m on m.id=f.message_id
 join charts c on c.id=m.chart_id
 join chart_public_ids i on i.chart_id=c.id
 join chart_publications p on p.chart_id=c.id
 join chart_versions source on source.id=m.version_id and source.chart_id=c.id
 join chart_versions current_version on current_version.id=p.version_id and current_version.chart_id=c.id
 left join chart_versions fix on fix.id=f.fix_version_id and fix.chart_id=c.id`;

function publicChartExists(db: Handle) {
 const chart = publicChartVisibilityQuery(db.select({ id: charts.id }).from(chartPublications).$dynamic())
  .where(and(publicChartAllowed(), eq(charts.id, sql`m.chart_id`)));
 return sql`exists (${chart})`;
}

function feedbackVisible(db: Handle) {
 return sql`m.root_id is null and c.owner_id is not null and c.owner_id<>m.author_id
  and ${visible("message", "m")} and ${publicChartExists(db)}`;
}

async function feedbackItem(ctx: StorageContext, row: FeedbackWorkRow, chart: PublicChartDto | undefined): Promise<ChartFeedbackItem | null> {
 if (!chart || chart.versionId !== row.current_version_id) return null;
 const message = await messageDto(ctx, row, chart.versionId === row.version_id ? chart : undefined);
 if (message.state !== "visible") return null;
 const feedback = feedbackState(row);
 return { id: row.id, chartPublicId: row.chart_public_id, chartTitle: row.chart_title,
  sourceVersionId: row.version_id, sourceVersionNumber: row.source_version_number,
  currentVersionId: row.current_version_id, currentVersionNumber: row.current_version_number,
  updatedAt: new Date(row.feedback_updated_at).toISOString(), message: { ...message, feedback }, feedback };
}

export async function listChartFeedback(ctx: StorageContext, ownerId: string, input: { chart?: string; status?: ChartFeedbackStatus; cursor?: string }) {
 await requireActiveSocialUser(ctx.db, ownerId);
 const { chart, status, cursor } = input;
 const pagination = page(cursor, { chartFeedback: ownerId, chart: chart ?? null, status: status ?? null });
 const records = await rows<FeedbackWorkRow>(ctx.db, sql`select ${feedbackWorkFields} ${feedbackWorkTables}
  where c.owner_id=${ownerId} and ${feedbackVisible(ctx.db)}
   ${chart ? sql`and i.public_id=${chart}::bigint` : sql``}
   ${status ? sql`and f.status=${status}` : sql``}
   and ${pagination.condition(sql`f.updated_at`, sql`f.message_id`)}
  order by f.updated_at desc,f.message_id desc limit 21`);
 const list = records.slice(0, 20), last = list.at(-1);
 const publicCharts = new Map((await getPublicChartsByIds(ctx, [...new Set(list.map(row => row.chart_id))])).map(chart => [chart.id, chart]));
 const items = (await Promise.all(list.map(row => feedbackItem(ctx, row, publicCharts.get(row.chart_id))))).filter(item => item !== null);
 return { items, nextCursor: records.length > 20 && last ? pagination.encode(new Date(last.feedback_updated_at), last.id) : null };
}

export async function updateChartFeedback(ctx: StorageContext, ownerId: string, messageId: string, input: ChartFeedbackUpdate): Promise<ChartFeedbackItem> {
 const fixVersionId = input.status === "fixed" ? input.fixVersionId.toLowerCase() : null;
 const result = await withSocialUser(ctx.db, ownerId, async tx => {
  const [row] = await rows<FeedbackWorkRow>(tx, sql`select ${feedbackWorkFields} ${feedbackWorkTables}
   where f.message_id=${messageId}::uuid and c.owner_id=${ownerId} and ${feedbackVisible(tx)}
   for update of f for share of m,c,p`);
  if (!row) throw missing();
  if (row.feedback_status === input.status && row.fix_version_id === fixVersionId) return row;
  if (row.feedback_revision !== input.expectedRevision || row.feedback_revision >= 2147483647) throw conflict();
  if (input.status === "acknowledged" && row.feedback_status !== "open") throw conflict();
  if (input.status === "fixed" && (fixVersionId !== row.current_version_id ||
   row.current_version_number <= Math.max(row.source_version_number, row.fix_version_number ?? 0))) throw conflict("DISCUSSION_VERSION_CHANGED");

  const updatedAt = await storageTime(tx);
  const revision = row.feedback_revision + 1;
  await tx.update(chartFeedback).set({ status: input.status, revision, fixVersionId, updatedAt }).where(eq(chartFeedback.messageId, messageId));
  // The status and its outbox event commit together. The recipient lock is
  // taken during delivery, after this chart-owner transaction has released its locks.
  const [barrier] = await rows<{ sequence: number }>(tx, sql`select ${exported} sequence`);
  await tx.insert(discussionOutbox).values({ actorId: ownerId, recipientId: row.author_id, kind: "chart_feedback",
   messageId, feedbackVersionId: fixVersionId, sequence: Number(barrier.sequence), createdAt: updatedAt });
  return { ...row, feedback_status: input.status, feedback_revision: revision, feedback_updated_at: updatedAt,
   fix_version_id: fixVersionId, fix_version_number: fixVersionId ? row.current_version_number : null };
 });
 const [chart] = await getPublicChartsByIds(ctx, [result.chart_id]);
 const item = await feedbackItem(ctx, result, chart);
 if (!item) throw missing();
 return item;
}

function feedbackNoticeRows(db: Handle, messageId: SQL, recipient: SQL, fixVersionId: SQL) {
 return sql`${feedbackWorkTables}
  left join chart_versions delivered_fix on delivered_fix.id=${fixVersionId} and delivered_fix.chart_id=c.id
  where m.id=${messageId} and m.author_id=${recipient} and ${feedbackVisible(db)}
   and (${fixVersionId} is null or (delivered_fix.ordinal>source.ordinal and delivered_fix.ordinal<=current_version.ordinal))`;
}

export function feedbackNoticeVisible(db: Handle, messageId: SQL, recipient: SQL, fixVersionId: SQL) {
 return sql`exists (select 1 ${feedbackNoticeRows(db, messageId, recipient, fixVersionId)})`;
}

export async function chartFeedbackNotice(db: Handle, recipient: string, messageId: string | null, fixVersionId: string | null) {
 if (!messageId) return null;
 const [row] = await rows<{ public_id: string; title: string; version_id: string; source_version_id: string; fix_ordinal: number | null }>(db, sql`
  select i.public_id::text,p.title,p.version_id,m.version_id source_version_id,delivered_fix.ordinal fix_ordinal
  ${feedbackNoticeRows(db, sql`${messageId}::uuid`, sql`${recipient}`, sql`${fixVersionId}::uuid`)}`);
 if (!row) return null;
 const feedback: ChartFeedbackNotice = { status: fixVersionId ? "fixed" : "acknowledged", chartTitle: row.title, versionNumber: row.fix_ordinal };
 const fragment = row.version_id === row.source_version_id ? `#message-${messageId}` : "";
 return { feedback, href: `/charts/${row.public_id}${fragment}` };
}

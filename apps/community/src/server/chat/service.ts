import { and, count, desc, eq, getTableColumns, gt, inArray, lt, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { HTTPException } from "hono/http-exception";
import type { ChatMessage, ChatThread } from "@/shared/chat";
import { isPublicUserId } from "@/shared/user-public-id";
import { publicChartAllowed, publicChartVisibilityQuery } from "../charts/publication";
import type { Db } from "../db/client";
import {
  chatMessages, chatPreferences, chatReports, chatRequestCutoffs, chatThreads,
  chartPublications, chartPublicIds, user, userPublicIds,
} from "../db/schema";
import { attachContentObservations, type CaptureContentObservation } from "../location/content-profile";
import { requireActiveSocialUser } from "../services/social-page";
import type { DbTransaction } from "../storage/contracts";
import type { JournalBarrierContext } from "../charts/publication-journal";
import { withStorageTransaction } from "../storage/transactions";
import { awaitChatPrivacy, recordChatPrivacy } from "./privacy-journal";
import { chatChanged } from "./realtime";
import { notBlockedBetween } from "../services/social-privacy";
import { writeAccountBlock } from "../following/blocks";
import { rows } from "../following/core";
import { chatRequestAllowed, effectiveRequestPolicy, getChatRequestPolicy, mutualFollowers } from "./request-policy";

const messagePageSize = 50;
const recipientResultLimit = 12;
const maxRecentRequests = 8;
const maxPendingIncomingRequests = 15;
const maxRecentIncomingRequests = 30;
const maxSequence = 2147483647;
const peer = alias(user, "chat_peer");
const requestMessage = alias(chatMessages, "chat_request");
type ChatDb = Db | DbTransaction;
type Thread = typeof chatThreads.$inferSelect;

const notFound = () => new HTTPException(404, { message: "Chat unavailable" });
const conflict = () => new HTTPException(409, { message: "Chat state changed" });
const recently = sql`now() - interval '24 hours'`;
const participates = (actor: string) => or(eq(chatThreads.userLowId, actor), eq(chatThreads.userHighId, actor));
const pairFilter = (low: string, high: string) => and(eq(chatThreads.userLowId, low), eq(chatThreads.userHighId, high));
const counterpart = (thread: Thread, actor: string) => thread.userLowId === actor ? thread.userHighId : thread.userLowId;
const peerId = (actor: string) => sql<string>`case when ${chatThreads.userLowId} = ${actor} then ${chatThreads.userHighId} else ${chatThreads.userLowId} end`;
const readSequence = (actor: string) => sql<number>`case when ${chatThreads.userLowId} = ${actor} then ${chatThreads.lowReadSequence} else ${chatThreads.highReadSequence} end`;
const journalExported = sql`(select exported_sequence from storage_journal_progress where id = 'global')`;
const bothActive = sql`2 = (select count(*) from ${user} where ${user.status} = 'active' and ${user.id} in (${chatThreads.userLowId}, ${chatThreads.userHighId}))`;
const neitherBlocked = notBlockedBetween(chatThreads.userLowId, chatThreads.userHighId);

function threadRows(db: ChatDb, actor: string) {
  return db.select({
    ...getTableColumns(chatThreads), peerName: peer.name, publicId: userPublicIds.publicId, requestText: requestMessage.text,
    unread: sql<boolean>`exists (select 1 from ${chatMessages} where ${chatMessages.threadId} = ${chatThreads.id}
      and ${chatMessages.senderId} <> ${actor} and ${chatMessages.sequence} > ${readSequence(actor)})`,
  }).from(chatThreads)
    .innerJoin(peer, eq(peer.id, peerId(actor)))
    .innerJoin(userPublicIds, and(eq(userPublicIds.userId, peer.id), sql`${userPublicIds.journalSequence} <= ${journalExported}`))
    .leftJoin(requestMessage, and(eq(requestMessage.threadId, chatThreads.id), eq(requestMessage.sequence, 1)))
    .$dynamic();
}

function threadDto(row: Thread & { peerName: string; publicId: bigint; requestText: string | null; unread: boolean }, actor: string): ChatThread {
  return {
    id: row.id, status: row.status === "rejected" ? "closed" : row.status,
    initiatedByMe: row.requesterId === actor, peer: { publicId: row.publicId.toString(), name: row.peerName },
    chartPublicId: row.chartPublicId?.toString() ?? null, updatedAt: row.updatedAt.toISOString(),
    unread: row.status !== "rejected" && row.unread,
    requestText: row.status === "pending" ? row.requestText : null, lastSequence: row.lastSequence,
  };
}

function messageDto(row: typeof chatMessages.$inferSelect, actor: string): ChatMessage {
  const authoredByMe = row.senderId === actor;
  return { sequence: row.sequence, text: row.text, authoredByMe, createdAt: row.createdAt.toISOString(), clientId: authoredByMe ? row.clientId : null };
}

const chatObservationId = (threadId: string, sequence: number) => `${threadId}:${sequence}`;

async function includeRequestObservations(db: ChatDb, threads: ChatThread[]): Promise<ChatThread[]> {
  const items = await attachContentObservations(db, "chat", threads, thread =>
    thread.requestText === null ? null : chatObservationId(thread.id, 1));
  return items.map(({ profileObservation, ...thread }) =>
    profileObservation ? { ...thread, requestObservation: profileObservation } : thread);
}

export async function getChatOverview(db: Db, actor: string) {
  await requireActiveSocialUser(db, actor);
  const [requestPolicy, threads] = await Promise.all([
    getChatRequestPolicy(db, actor),
    threadRows(db, actor).where(and(participates(actor), bothActive, neitherBlocked))
      .orderBy(sql`(${chatThreads.status} = 'pending') desc`, desc(chatThreads.updatedAt), desc(chatThreads.id)).limit(100),
  ]);
  return { enabled: requestPolicy !== "off", requestPolicy, threads: await includeRequestObservations(db, threads.map(row => threadDto(row, actor))) };
}

export async function searchChatRecipients(db: Db, actor: string, query: string) {
  await requireActiveSocialUser(db, actor);
  const numeric = /^[0-9]+$/u.test(query);
  if (numeric && !isPublicUserId(query)) return [];

  const name = sql`lower(${user.name})`;
  const needle = sql`lower(${query})`;
  const position = sql`strpos(${name}, ${needle})`;
  const match = numeric ? eq(userPublicIds.publicId, BigInt(query))
    : Array.from(query).length === 1 ? sql`${name} = ${needle}` : sql`${position} > 0`;
  const rank = sql`case when ${name} = ${needle} then 0 when ${position} = 1 then 1 else 2 end`;
  const rows = await db.select({ publicId: userPublicIds.publicId, name: user.name }).from(chatPreferences)
    .innerJoin(user, eq(user.id, chatPreferences.userId))
    .innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .where(and(
      match, ne(user.id, actor), eq(user.status, "active"),
      sql`(${effectiveRequestPolicy} = 'all' or (${effectiveRequestPolicy} = 'mutual' and ${mutualFollowers(actor, user.id)}))`,
      sql`${userPublicIds.journalSequence} <= ${journalExported}`,
      notBlockedBetween(actor, user.id),
      sql`not exists (select 1 from ${chatRequestCutoffs} where
        (${chatRequestCutoffs.userLowId} = ${actor} and ${chatRequestCutoffs.userHighId} = ${user.id}) or
        (${chatRequestCutoffs.userHighId} = ${actor} and ${chatRequestCutoffs.userLowId} = ${user.id}))`,
    ))
    .orderBy(rank, sql`${name} collate "C"`, userPublicIds.publicId)
    .limit(recipientResultLimit);
  return rows.map(row => ({ publicId: row.publicId.toString(), name: row.name }));
}

async function lockActivePair(tx: DbTransaction, ids: string[]) {
  const rows = await tx.select({ status: user.status }).from(user).where(inArray(user.id, ids))
    .orderBy(sql`${user.id} collate "C"`).for("update");
  if (rows.length !== ids.length || rows.some(row => row.status !== "active")) throw notFound();
}

async function assertNotBlocked(db: ChatDb, first: string, second: string) {
  const [row] = await rows<{ allowed: boolean }>(db, sql`select ${notBlockedBetween(first, second)} as allowed`);
  if (!row.allowed) throw notFound();
}

async function withThreadWrite<T>(db: Db, actor: string, threadId: string,
  run: (tx: DbTransaction, thread: Thread, other: string) => Promise<T>, allowBlocked = false) {
  return withStorageTransaction(db, async tx => {
    const [candidate] = await tx.select().from(chatThreads).where(and(eq(chatThreads.id, threadId), participates(actor)));
    if (!candidate) throw notFound();
    const other = counterpart(candidate, actor);
    await lockActivePair(tx, [candidate.userLowId, candidate.userHighId]);
    if (!allowBlocked) await assertNotBlocked(tx, actor, other);
    const [thread] = await tx.select().from(chatThreads).where(eq(chatThreads.id, threadId)).for("update");
    if (!thread) throw notFound();
    return { result: await run(tx, thread, other), other };
  });
}

export async function createChatRequest(db: Db, actor: string, input: { recipientPublicId: string; chartPublicId?: string; text: string }, capture?: CaptureContentObservation) {
  const { result, other } = await withStorageTransaction(db, async tx => {
    const [target] = await tx.select({ id: userPublicIds.userId }).from(userPublicIds).where(and(
      eq(userPublicIds.publicId, BigInt(input.recipientPublicId)), sql`${userPublicIds.journalSequence} <= ${journalExported}`,
    ));
    if (!target || target.id === actor) throw notFound();
    const other = target.id;
    const [low, high] = [actor, other].sort();
    await lockActivePair(tx, [low, high]);
    await assertNotBlocked(tx, actor, other);
    if (!await chatRequestAllowed(tx, actor, other)) throw notFound();
    const [cutoff] = await tx.select({ sequence: chatRequestCutoffs.journalSequence }).from(chatRequestCutoffs).where(and(
      eq(chatRequestCutoffs.userLowId, low), eq(chatRequestCutoffs.userHighId, high),
    ));
    if (cutoff) throw notFound();

    const chartPublicId = input.chartPublicId ? BigInt(input.chartPublicId) : null;
    const [prior] = await threadRows(tx, actor).where(pairFilter(low, high));
    if (prior) {
      if (prior.status === "pending" && prior.requesterId === actor && prior.requestText === input.text && prior.chartPublicId === chartPublicId) {
        const [result] = await includeRequestObservations(tx, [threadDto(prior, actor)]);
        return { result: result!, other };
      }
      throw conflict();
    }

    const [outgoing] = await tx.select({ total: count() }).from(chatThreads).where(and(eq(chatThreads.requesterId, actor), sql`${chatThreads.createdAt} >= ${recently}`));
    const [incoming] = await tx.select({
      recent: sql<number>`count(*) filter (where ${chatThreads.createdAt} >= ${recently})::int`,
      pending: sql<number>`count(*) filter (where ${chatThreads.status} = 'pending')::int`,
    }).from(chatThreads).where(and(participates(other), sql`${chatThreads.requesterId} <> ${other}`));
    if (outgoing.total >= maxRecentRequests || incoming.recent >= maxRecentIncomingRequests || incoming.pending >= maxPendingIncomingRequests)
      throw new HTTPException(429, { message: "Chat request limit reached" });

    if (chartPublicId !== null) {
      const [chart] = await publicChartVisibilityQuery(tx.select({ id: chartPublicIds.publicId }).from(chartPublications).$dynamic())
        .where(and(eq(chartPublicIds.publicId, chartPublicId), publicChartAllowed())).limit(1);
      if (!chart) throw notFound();
    }
    const [thread] = await tx.insert(chatThreads).values({ userLowId: low, userHighId: high, requesterId: actor,
      chartPublicId, lowReadSequence: low === actor ? 1 : 0, highReadSequence: high === actor ? 1 : 0 }).returning();
    await tx.insert(chatMessages).values({ threadId: thread.id, sequence: 1, senderId: actor, text: input.text });
    await capture?.(tx, "chat", chatObservationId(thread.id, 1));
    const [row] = await threadRows(tx, actor).where(eq(chatThreads.id, thread.id));
    const [result] = await includeRequestObservations(tx, [threadDto(row, actor)]);
    return { result: result!, other };
  });
  chatChanged(actor, other);
  return result;
}

export async function acceptChatRequest(db: Db, actor: string, threadId: string) {
  const { other } = await withThreadWrite(db, actor, threadId, async (tx, thread) => {
    if (thread.requesterId === actor || thread.status === "rejected") throw notFound();
    if (thread.status === "pending") await tx.update(chatThreads).set({ status: "accepted", updatedAt: new Date() })
      .where(eq(chatThreads.id, threadId));
  });
  chatChanged(actor, other);
}

export async function rejectChatRequest(ctx: JournalBarrierContext, actor: string, threadId: string) {
  const { result: sequence, other } = await withThreadWrite(ctx.db, actor, threadId, async (tx, thread, otherUserId) => {
    if (thread.requesterId === actor || thread.status === "accepted") throw notFound();
    if (thread.status === "rejected") return thread.privacySequence;
    const sequence = await recordChatPrivacy(tx, { version: 1, action: "reject", threadId, actorId: actor, otherUserId });
    await tx.insert(chatRequestCutoffs).values({ userLowId: thread.userLowId, userHighId: thread.userHighId, journalSequence: sequence });
    await tx.update(chatThreads).set({ status: "rejected", privacySequence: sequence, updatedAt: new Date() }).where(eq(chatThreads.id, threadId));
    return sequence;
  });
  chatChanged(actor, other);
  await awaitChatPrivacy(ctx, sequence);
}

export async function listChatMessages(db: Db, actor: string, threadId: string, page: { after?: number; before?: number }) {
  return db.transaction(async tx => {
    const [thread] = await tx.select({ status: chatThreads.status }).from(chatThreads)
      .where(and(eq(chatThreads.id, threadId), participates(actor), bothActive, neitherBlocked));
    if (thread?.status !== "accepted") throw notFound();
    const ascending = page.after !== undefined;
    const rows = await tx.select().from(chatMessages).where(and(eq(chatMessages.threadId, threadId),
      page.after === undefined ? undefined : gt(chatMessages.sequence, page.after),
      page.before === undefined ? undefined : lt(chatMessages.sequence, page.before)))
      .orderBy(ascending ? chatMessages.sequence : desc(chatMessages.sequence)).limit(messagePageSize + 1);
    const messages = await attachContentObservations(tx, "chat", rows.slice(0, messagePageSize).map(row => messageDto(row, actor)),
      row => chatObservationId(threadId, row.sequence));
    return { messages: ascending ? messages : messages.reverse(), hasMore: rows.length > messagePageSize };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function sendChatMessage(db: Db, actor: string, threadId: string, input: { clientId: string; text: string }, capture?: CaptureContentObservation) {
  const { result, other } = await withThreadWrite(db, actor, threadId, async (tx, thread) => {
    if (thread.status !== "accepted") throw conflict();
    const [prior] = await tx.select().from(chatMessages).where(and(eq(chatMessages.threadId, threadId),
      eq(chatMessages.senderId, actor), eq(chatMessages.clientId, input.clientId)));
    if (prior) {
      if (prior.text !== input.text) throw conflict();
      const [message] = await attachContentObservations(tx, "chat", [messageDto(prior, actor)], row => chatObservationId(threadId, row.sequence));
      return { message: message!, created: false };
    }
    if (thread.lastSequence >= maxSequence) throw conflict();
    const sequence = thread.lastSequence + 1;
    const [row] = await tx.insert(chatMessages).values({ threadId, sequence, senderId: actor, ...input }).returning();
    await tx.update(chatThreads).set({ lastSequence: sequence, updatedAt: row.createdAt }).where(eq(chatThreads.id, threadId));
    await capture?.(tx, "chat", chatObservationId(threadId, sequence));
    const [message] = await attachContentObservations(tx, "chat", [messageDto(row, actor)], row => chatObservationId(threadId, row.sequence));
    return { message: message!, created: true };
  });
  if (result.created) chatChanged(actor, other);
  return result;
}

export async function markChatRead(db: Db, actor: string, threadId: string, sequence: number) {
  const { result } = await withThreadWrite(db, actor, threadId, async (tx, thread) => {
    if (thread.status === "rejected") throw notFound();
    const low = thread.userLowId === actor;
    const current = low ? thread.lowReadSequence : thread.highReadSequence;
    const next = Math.min(sequence, thread.lastSequence);
    if (next <= current) return false;
    await tx.update(chatThreads).set(low ? { lowReadSequence: next } : { highReadSequence: next }).where(eq(chatThreads.id, threadId));
    return true;
  });
  if (result) chatChanged(actor);
}

export async function blockChatPeer(ctx: JournalBarrierContext, actor: string, threadId: string) {
  const { result: sequence, other } = await withThreadWrite(ctx.db, actor, threadId,
    (tx, _thread, otherUserId) => writeAccountBlock(tx, actor, otherUserId, true), true);
  chatChanged(actor, other);
  await awaitChatPrivacy(ctx, sequence);
}

export async function reportChatMessage(db: Db, actor: string, threadId: string, input: { messageSequence: number; reason: string }) {
  await withThreadWrite(db, actor, threadId, async (tx, thread, other) => {
    if (thread.status === "rejected") throw notFound();
    const [message] = await tx.select().from(chatMessages).where(and(eq(chatMessages.threadId, threadId),
      eq(chatMessages.sequence, input.messageSequence), eq(chatMessages.senderId, other)));
    if (!message) throw notFound();
    await tx.insert(chatReports).values({ threadId, messageSequence: message.sequence, reporterId: actor, reportedUserId: other,
      reason: input.reason, evidenceText: message.text, messageCreatedAt: message.createdAt }).onConflictDoNothing();
  });
}

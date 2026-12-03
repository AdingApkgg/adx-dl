import { sql } from "drizzle-orm";
import { bigint, boolean, check, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { CHAT_REQUEST_POLICIES } from "@/shared/chat";
import { user } from "./auth";

const tz = { withTimezone: true } as const;

export const chatPreferences = pgTable("chat_preferences", {
  userId: text().primaryKey().references(() => user.id, { onDelete: "cascade" }),
  enabled: boolean().notNull().default(false),
  requestPolicy: text({ enum: CHAT_REQUEST_POLICIES }).notNull().default("off"),
  requestJournalSequence: bigint({ mode: "number" }).notNull().default(0),
}, t => [check("chat_preferences_policy_check", sql`${t.requestPolicy} in ('all', 'mutual', 'off') and ${t.requestJournalSequence} >= 0`)]);

export const chatThreads = pgTable("chat_threads", {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  userLowId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  userHighId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  requesterId: text().notNull(),
  status: text({ enum: ["pending", "accepted", "rejected"] }).notNull().default("pending"),
  chartPublicId: bigint({ mode: "bigint" }),
  lastSequence: integer().notNull().default(1),
  lowReadSequence: integer().notNull().default(0),
  highReadSequence: integer().notNull().default(0),
  privacySequence: bigint({ mode: "number" }).notNull().default(0),
  createdAt: timestamp(tz).notNull().defaultNow(),
  updatedAt: timestamp(tz).notNull().defaultNow(),
}, t => [
  uniqueIndex("chat_threads_pair_uidx").on(t.userLowId, t.userHighId),
  index("chat_threads_low_updated_idx").on(t.userLowId, t.updatedAt),
  index("chat_threads_high_updated_idx").on(t.userHighId, t.updatedAt),
  index("chat_threads_request_rate_idx").on(t.requesterId, t.createdAt),
  check("chat_threads_participants_check", sql`${t.userLowId} collate "C" < ${t.userHighId} collate "C" and ${t.requesterId} in (${t.userLowId}, ${t.userHighId})`),
  check("chat_threads_state_check", sql`${t.status} in ('pending', 'accepted', 'rejected') and ${t.lastSequence} > 0 and ${t.lowReadSequence} between 0 and ${t.lastSequence} and ${t.highReadSequence} between 0 and ${t.lastSequence} and ${t.privacySequence} >= 0 and (${t.chartPublicId} is null or ${t.chartPublicId} > 0)`),
]);

export const chatMessages = pgTable("chat_messages", {
  threadId: uuid().notNull().references(() => chatThreads.id, { onDelete: "cascade" }),
  sequence: integer().notNull(),
  senderId: text().notNull(),
  clientId: uuid(),
  text: text().notNull(),
  createdAt: timestamp(tz).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.threadId, t.sequence] }),
  uniqueIndex("chat_messages_retry_uidx").on(t.threadId, t.senderId, t.clientId),
  check("chat_messages_contents_check", sql`${t.sequence} > 0 and char_length(${t.text}) between 1 and 2000 and (${t.clientId} is not null or ${t.sequence} = 1)`),
]);

export const chatBlocks = pgTable("chat_blocks", {
  id: uuid().notNull().default(sql`uuidv7()`),
  blockerId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  blockedId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  blocked: boolean().notNull().default(true),
  journalSequence: bigint({ mode: "number" }).notNull(),
  createdAt: timestamp(tz).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.blockerId, t.blockedId] }),
  index("chat_blocks_blocked_idx").on(t.blockedId),
  uniqueIndex("chat_blocks_id_uidx").on(t.id),
  check("chat_blocks_participants_check", sql`${t.blockerId} <> ${t.blockedId} and ${t.journalSequence} > 0`),
]);

export const chatRequestCutoffs = pgTable("chat_request_cutoffs", {
  userLowId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  userHighId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  journalSequence: bigint({ mode: "number" }).notNull(),
}, t => [
  primaryKey({ columns: [t.userLowId, t.userHighId] }),
  index("chat_request_cutoffs_high_idx").on(t.userHighId),
  check("chat_request_cutoffs_pair_check", sql`${t.userLowId} collate "C" < ${t.userHighId} collate "C" and ${t.journalSequence} > 0`),
]);

export const chatReports = pgTable("chat_reports", {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  threadId: uuid().notNull(),
  messageSequence: integer().notNull(),
  reporterId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  reportedUserId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  reason: text().notNull(),
  evidenceText: text().notNull(),
  messageCreatedAt: timestamp(tz).notNull(),
  createdAt: timestamp(tz).notNull().defaultNow(),
  resolvedAt: timestamp(tz),
  resolvedBy: text().references(() => user.id, { onDelete: "set null" }),
  resolution: text({ enum: ["dismissed", "handled"] }),
}, t => [
  foreignKey({ columns: [t.threadId, t.messageSequence], foreignColumns: [chatMessages.threadId, chatMessages.sequence], name: "chat_reports_message_fk" }).onDelete("cascade"),
  uniqueIndex("chat_reports_once_uidx").on(t.threadId, t.messageSequence, t.reporterId),
  index("chat_reports_queue_idx").on(t.resolvedAt, t.createdAt),
  index("chat_reports_reporter_idx").on(t.reporterId),
  index("chat_reports_target_idx").on(t.reportedUserId),
  check("chat_reports_state_check", sql`${t.reporterId} <> ${t.reportedUserId} and char_length(${t.reason}) between 1 and 500 and char_length(${t.evidenceText}) between 1 and 2000 and (${t.resolution} is null or ${t.resolution} in ('dismissed', 'handled')) and (${t.resolvedAt} is null) = (${t.resolution} is null)`),
]);

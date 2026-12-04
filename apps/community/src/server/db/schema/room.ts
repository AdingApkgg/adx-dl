import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { ROOM_MESSAGE_MAX, type RoomEmoji } from "@/shared/room";
import { user } from "./auth";

export const roomMessages = pgTable("room_messages", {
  sequence: integer().primaryKey().generatedAlwaysAsIdentity(),
  senderId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  clientId: uuid().notNull(),
  text: text(),
  bodyFormat: text().$type<"plain" | "markdown">().notNull().default("markdown"),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp({ withTimezone: true }),
  // Keep the anchor after account purge, so the reply can show an unavailable quote.
  replyToSequence: integer(),
  revision: integer().notNull().default(1),
  editedAt: timestamp({ withTimezone: true }),
  initialRequestHash: text(),
}, t => [
  uniqueIndex("room_messages_client_uidx").on(t.senderId, t.clientId),
  index("room_messages_sender_rate").on(t.senderId, t.createdAt),
  index("room_messages_visible_sequence").on(t.sequence).where(sql`${t.removedAt} is null`),
  check("room_messages_body_format", sql`${t.bodyFormat} in ('plain','markdown')`),
  check("room_messages_revision_check", sql`${t.revision} > 0`),
  check("room_messages_reply_check", sql`${t.replyToSequence} is null or ${t.replyToSequence} < ${t.sequence}`),
  check("room_messages_text_check", sql`(${t.removedAt} is null and ${t.text} is not null and char_length(${t.text}) between 1 and ${sql.raw(String(ROOM_MESSAGE_MAX))}) or (${t.removedAt} is not null and ${t.text} is null)`),
]);

export const roomMessageRecipients = pgTable("room_message_recipients", {
  id: uuid().defaultRandom().primaryKey(),
  messageSequence: integer().notNull().references(() => roomMessages.sequence, { onDelete: "cascade" }),
  userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  mentioned: boolean().notNull(),
  notify: boolean().notNull(),
  readAt: timestamp({ withTimezone: true }),
}, t => [
  unique("room_message_recipients_unique").on(t.messageSequence, t.userId),
  index("room_message_recipients_inbox").on(t.userId, t.messageSequence).where(sql`${t.notify}`),
]);

export const roomMessageReactions = pgTable("room_message_reactions", {
  messageSequence: integer().notNull().references(() => roomMessages.sequence, { onDelete: "cascade" }),
  userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  emoji: text().$type<RoomEmoji>().notNull(),
}, t => [
  primaryKey({ columns: [t.messageSequence, t.userId, t.emoji] }),
  check("room_message_reactions_emoji_check", sql`${t.emoji} in ('👍','❤️','😂','🎉','👀','🙏')`),
]);

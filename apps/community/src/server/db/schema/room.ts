import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { ROOM_MESSAGE_MAX } from "@/shared/room";
import { user } from "./auth";

export const roomMessages = pgTable("room_messages", {
  sequence: integer().primaryKey().generatedAlwaysAsIdentity(),
  senderId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  clientId: uuid().notNull(),
  text: text(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp({ withTimezone: true }),
}, t => [
  uniqueIndex("room_messages_client_uidx").on(t.senderId, t.clientId),
  index("room_messages_sender_rate").on(t.senderId, t.createdAt),
  index("room_messages_visible_sequence").on(t.sequence).where(sql`${t.removedAt} is null`),
  check("room_messages_text_check", sql`(${t.removedAt} is null and ${t.text} is not null and char_length(${t.text}) between 1 and ${sql.raw(String(ROOM_MESSAGE_MAX))}) or (${t.removedAt} is not null and ${t.text} is null)`),
]);

import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { PortablePlaySettings } from "@/shared/play-settings-backup";
import { user } from "./auth";

export const playSettingsBackups = pgTable("play_settings_backups", {
  userId: text().primaryKey().references(() => user.id, { onDelete: "cascade" }),
  speed: doublePrecision().notNull(),
  volume: doublePrecision().notNull(),
  hitVolume: doublePrecision().notNull(),
  guideVolume: doublePrecision().notNull(),
  brightness: doublePrecision().notNull(),
  line: text().$type<PortablePlaySettings["line"]>().notNull(),
  feedback: boolean().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull().default(sql`clock_timestamp()`),
}, t => [check("play_settings_backups_values_check", sql`
  ${t.speed} between 1 and 10 and ${t.volume} between 0 and 100 and ${t.hitVolume} between 0 and 100
  and ${t.guideVolume} between 0 and 100 and ${t.brightness} between 0 and 40
  and ${t.line} in ('simple', 'noLine', 'blind')
`)]);

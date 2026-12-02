import { sql } from "drizzle-orm";
import { bigint, check, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

/** Detached pairs remain discoverable for CAS reconciliation. */
export const avatarCasObjects = pgTable("avatar_cas_objects", {
  id: text().primaryKey(),
  webpSha256: text().notNull(),
  webpSize: bigint({ mode: "number" }).notNull(),
  avifSha256: text().notNull(),
  avifSize: bigint({ mode: "number" }).notNull(),
  createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check("avatar_cas_objects_hash_check", sql`${t.id} ~ '^[0-9a-f]{64}$' and ${t.webpSha256} ~ '^[0-9a-f]{64}$' and ${t.avifSha256} ~ '^[0-9a-f]{64}$'`),
  check("avatar_cas_objects_size_check", sql`${t.webpSize} between 1 and 524288 and ${t.avifSize} between 1 and 524288`),
  index("avatar_cas_objects_webp_idx").on(t.webpSha256),
  index("avatar_cas_objects_avif_idx").on(t.avifSha256),
]);

export const avatarCas = pgTable("avatar_cas", {
  userId: text().primaryKey().references(() => user.id, { onDelete: "cascade" }),
  objectId: text().notNull().references(() => avatarCasObjects.id, { onDelete: "restrict" }),
  sourceSha256: text().notNull(),
  legacySha256: text(),
}, (t) => [
  check("avatar_cas_source_hash_check", sql`${t.sourceSha256} ~ '^[0-9a-f]{64}$'`),
  check("avatar_cas_legacy_hash_check", sql`${t.legacySha256} is null or ${t.legacySha256} ~ '^[0-9a-f]{64}$'`),
  index("avatar_cas_legacy_idx").on(t.legacySha256),
  index("avatar_cas_object_idx").on(t.objectId),
]);

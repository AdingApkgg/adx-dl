CREATE TABLE IF NOT EXISTS "avatar_cas_objects" (
  "id" text PRIMARY KEY,
  "webp_sha256" text NOT NULL,
  "webp_size" bigint NOT NULL,
  "avif_sha256" text NOT NULL,
  "avif_size" bigint NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "avatar_cas_objects_hash_check" CHECK ("id" ~ '^[0-9a-f]{64}$' and "webp_sha256" ~ '^[0-9a-f]{64}$' and "avif_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "avatar_cas_objects_size_check" CHECK ("webp_size" between 1 and 524288 and "avif_size" between 1 and 524288)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "avatar_cas_objects_webp_idx" ON "avatar_cas_objects" ("webp_sha256");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "avatar_cas_objects_avif_idx" ON "avatar_cas_objects" ("avif_sha256");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "avatar_cas" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "object_id" text NOT NULL REFERENCES "avatar_cas_objects" ("id") ON DELETE RESTRICT,
  "source_sha256" text NOT NULL,
  "legacy_sha256" text,
  CONSTRAINT "avatar_cas_source_hash_check" CHECK ("source_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "avatar_cas_legacy_hash_check" CHECK ("legacy_sha256" is null or "legacy_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "avatar_cas_object_idx" ON "avatar_cas" ("object_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "avatar_cas_legacy_idx" ON "avatar_cas" ("legacy_sha256");
--> statement-breakpoint
ALTER TABLE "storage_tombstones" DROP CONSTRAINT "storage_tombstones_kind_check";
--> statement-breakpoint
ALTER TABLE "storage_tombstones" ADD CONSTRAINT "storage_tombstones_kind_check" CHECK ("kind" in ('user_deleted','file_deleted','hash_blocked','media_revoked','avatar_cas_revoked','chart_permission','user_public_id','community_content','private_social','private_library'));
--> statement-breakpoint
ALTER TABLE "storage_tombstones" DROP CONSTRAINT "storage_tombstones_subject_check";
--> statement-breakpoint
ALTER TABLE "storage_tombstones" ADD CONSTRAINT "storage_tombstones_subject_check" CHECK (
  ("kind" in ('private_social','private_library') and "payload" is not null) or
  ("kind" = 'community_content' and "payload" is not null) or
  ("kind" = 'user_public_id' and "user_id" is not null and "payload" is not null) or
  ("kind" = 'chart_permission' and "payload" is not null) or
  ("kind" = 'user_deleted' and "user_id" is not null) or
  ("kind" = 'file_deleted' and "file_id" is not null) or
  ("kind" in ('hash_blocked','media_revoked') and "sha256" is not null) or
  ("kind" = 'avatar_cas_revoked' and "user_id" is not null and "file_id" is null and "sha256" is not null and "generation" is not null and "generation" > 0 and "payload" is null)
);

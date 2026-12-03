ALTER TABLE "storage_tombstones" DROP CONSTRAINT "storage_tombstones_kind_check";
--> statement-breakpoint
ALTER TABLE "storage_tombstones" ADD CONSTRAINT "storage_tombstones_kind_check" CHECK ("kind" in ('user_deleted','file_deleted','hash_blocked','media_revoked','avatar_cas_revoked','chart_permission','user_public_id','community_content','private_social','private_library','private_chat_control'));
--> statement-breakpoint
ALTER TABLE "storage_tombstones" DROP CONSTRAINT "storage_tombstones_subject_check";
--> statement-breakpoint
ALTER TABLE "storage_tombstones" ADD CONSTRAINT "storage_tombstones_subject_check" CHECK (
  ("kind" in ('private_social','private_library','private_chat_control') and "payload" is not null) or
  ("kind" = 'community_content' and "payload" is not null) or
  ("kind" = 'user_public_id' and "user_id" is not null and "payload" is not null) or
  ("kind" = 'chart_permission' and "payload" is not null) or
  ("kind" = 'user_deleted' and "user_id" is not null) or
  ("kind" = 'file_deleted' and "file_id" is not null) or
  ("kind" in ('hash_blocked','media_revoked') and "sha256" is not null) or
  ("kind" = 'avatar_cas_revoked' and "user_id" is not null and "file_id" is null and "sha256" is not null and "generation" is not null and "generation" > 0 and "payload" is null)
);

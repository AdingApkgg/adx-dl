CREATE TABLE "profile_observations" (
  "kind" text NOT NULL,
  "subject_id" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "profiles"("user_id") ON DELETE CASCADE,
  "country_code" text,
  "region" text,
  "city" text,
  "os" text,
  "browser" text,
  "observed_at" timestamp with time zone NOT NULL,
  PRIMARY KEY ("kind", "subject_id"),
  CONSTRAINT "profile_observations_kind_check" CHECK ("kind" IN ('profile', 'topic', 'message', 'room', 'chat')),
  CONSTRAINT "profile_observations_profile_owner_check" CHECK ("kind" <> 'profile' OR "subject_id" = "user_id")
);
--> statement-breakpoint
CREATE INDEX "profile_observations_user_idx" ON "profile_observations" ("user_id");

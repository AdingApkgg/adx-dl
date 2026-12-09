CREATE TABLE "play_score_runs" (
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "id" uuid NOT NULL,
  "chart_public_id" bigint NOT NULL,
  "version_id" uuid NOT NULL REFERENCES "chart_versions" ("id") ON DELETE CASCADE,
  "difficulty" smallint NOT NULL CHECK ("difficulty" BETWEEN 1 AND 7),
  "title" text NOT NULL,
  "played_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "achievement_scaled" integer NOT NULL CHECK ("achievement_scaled" BETWEEN 0 AND 1010000),
  "dx_score" integer NOT NULL,
  "dx_max" integer NOT NULL,
  "combo" integer NOT NULL,
  "notes" integer NOT NULL,
  "clear" text NOT NULL CHECK ("clear" IN ('FAILED', 'CLEAR', 'FC', 'FC+', 'AP', 'AP+')),
  "counts" jsonb NOT NULL,
  "early" integer NOT NULL,
  "late" integer NOT NULL,
  "average_ms" double precision CHECK ("average_ms" BETWEEN -3610000 AND 3610000),
  PRIMARY KEY ("user_id", "id"),
  CONSTRAINT "play_score_runs_statistics_check" CHECK ("notes" BETWEEN 1 AND 1048576 AND "dx_max" = "notes" * 3
    AND "dx_score" BETWEEN 0 AND "dx_max" AND "combo" BETWEEN 0 AND "notes"),
  CONSTRAINT "play_score_runs_timing_check" CHECK ("early" BETWEEN 0 AND "notes" AND "late" BETWEEN 0 AND "notes" - "early")
);
--> statement-breakpoint
CREATE INDEX "play_score_runs_recent_idx" ON "play_score_runs" ("user_id", "played_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX "play_score_runs_chart_recent_idx" ON "play_score_runs" ("user_id", "chart_public_id", "played_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX "play_score_runs_best_idx" ON "play_score_runs" ("user_id", "chart_public_id", "version_id", "difficulty", "achievement_scaled" DESC, "dx_score" DESC, "played_at", "id");
--> statement-breakpoint
CREATE INDEX "play_score_runs_version_idx" ON "play_score_runs" ("version_id");
--> statement-breakpoint
CREATE TABLE "play_scores" (
  "version_id" uuid NOT NULL REFERENCES "chart_versions" ("id") ON DELETE CASCADE,
  "difficulty" smallint NOT NULL CHECK ("difficulty" BETWEEN 1 AND 7),
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "run_id" uuid NOT NULL,
  "achievement_scaled" integer NOT NULL CHECK ("achievement_scaled" BETWEEN 0 AND 1010000),
  "dx_score" integer NOT NULL,
  "dx_max" integer NOT NULL,
  "combo" integer NOT NULL,
  "notes" integer NOT NULL,
  "submitted_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("version_id", "difficulty", "user_id"),
  FOREIGN KEY ("user_id", "run_id") REFERENCES "play_score_runs" ("user_id", "id") ON DELETE CASCADE,
  CONSTRAINT "play_scores_statistics_check" CHECK ("notes" BETWEEN 1 AND 1048576 AND "dx_max" = "notes" * 3
    AND "dx_score" BETWEEN 0 AND "dx_max" AND "combo" BETWEEN 0 AND "notes")
);
--> statement-breakpoint
CREATE INDEX "play_scores_rank_idx" ON "play_scores" ("version_id", "difficulty", "achievement_scaled" DESC, "dx_score" DESC, "submitted_at");
--> statement-breakpoint
CREATE INDEX "play_scores_run_idx" ON "play_scores" ("user_id", "run_id");

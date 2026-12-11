ALTER TABLE "play_score_runs" ADD COLUMN "rule_version" text NOT NULL DEFAULT 'b71c722';
--> statement-breakpoint
ALTER TABLE "play_score_runs" ADD CONSTRAINT "play_score_runs_rule_version_check" CHECK ("rule_version" IN ('b71c722', 'c2ed50a'));
--> statement-breakpoint
ALTER TABLE "play_scores" ADD COLUMN "rule_version" text NOT NULL DEFAULT 'b71c722';
--> statement-breakpoint
ALTER TABLE "play_scores" DROP CONSTRAINT "play_scores_pkey";
--> statement-breakpoint
ALTER TABLE "play_scores" ADD CONSTRAINT "play_scores_rule_version_check" CHECK ("rule_version" IN ('b71c722', 'c2ed50a'));
--> statement-breakpoint
ALTER TABLE "play_scores" ADD CONSTRAINT "play_scores_pkey" PRIMARY KEY ("version_id", "difficulty", "rule_version", "user_id");
--> statement-breakpoint
DROP INDEX "play_score_runs_best_idx";
--> statement-breakpoint
CREATE INDEX "play_score_runs_best_idx" ON "play_score_runs" ("user_id", "chart_public_id", "version_id", "difficulty", "rule_version", "achievement_scaled" DESC, "dx_score" DESC, "played_at", "id");
--> statement-breakpoint
DROP INDEX "play_scores_rank_idx";
--> statement-breakpoint
CREATE INDEX "play_scores_rank_idx" ON "play_scores" ("version_id", "difficulty", "rule_version", "achievement_scaled" DESC, "dx_score" DESC, "submitted_at");

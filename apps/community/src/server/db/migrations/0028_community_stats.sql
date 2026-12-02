CREATE TABLE chart_daily_stats (
  day date NOT NULL,
  chart_id uuid NOT NULL REFERENCES charts (id) ON DELETE CASCADE,
  views bigint NOT NULL DEFAULT 0,
  downloads bigint NOT NULL DEFAULT 0,
  likes bigint NOT NULL DEFAULT 0,
  favorites bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (day, chart_id)
);
--> statement-breakpoint
CREATE INDEX chart_daily_stats_chart_idx ON chart_daily_stats (chart_id);
--> statement-breakpoint
CREATE TABLE chart_likes (
  chart_id uuid NOT NULL REFERENCES charts (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  PRIMARY KEY (chart_id, user_id)
);
--> statement-breakpoint
CREATE INDEX chart_likes_user_idx ON chart_likes (user_id);
--> statement-breakpoint
CREATE INDEX chart_favorites_chart_idx ON chart_favorites (chart_id);

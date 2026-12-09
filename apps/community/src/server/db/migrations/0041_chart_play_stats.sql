ALTER TABLE chart_daily_stats ADD COLUMN plays bigint NOT NULL DEFAULT 0 CHECK (plays >= 0);

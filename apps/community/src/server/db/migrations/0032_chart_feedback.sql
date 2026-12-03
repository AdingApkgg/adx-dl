CREATE TABLE chart_feedback (
  message_id uuid PRIMARY KEY REFERENCES discussion_messages(id) ON DELETE CASCADE,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  revision integer NOT NULL DEFAULT 1,
  fix_version_id uuid,
  updated_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds', clock_timestamp()),
  CONSTRAINT chart_feedback_kind_check CHECK (kind IN ('suggestion', 'issue')),
  CONSTRAINT chart_feedback_status_check CHECK (status IN ('open', 'acknowledged', 'fixed')),
  CONSTRAINT chart_feedback_revision_check CHECK (revision > 0),
  CONSTRAINT chart_feedback_fix_check CHECK ((status = 'fixed') = (fix_version_id IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX chart_feedback_status_updated ON chart_feedback(status, updated_at, message_id);
--> statement-breakpoint
ALTER TABLE discussion_outbox ADD COLUMN feedback_version_id uuid;
--> statement-breakpoint
ALTER TABLE discussion_notifications ADD COLUMN feedback_version_id uuid;

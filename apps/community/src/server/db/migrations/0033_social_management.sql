ALTER TABLE chat_preferences
  ADD COLUMN request_policy text NOT NULL DEFAULT 'off',
  ADD COLUMN request_journal_sequence bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT chat_preferences_policy_check CHECK (request_policy IN ('all', 'mutual', 'off') AND request_journal_sequence >= 0);
--> statement-breakpoint
UPDATE chat_preferences SET request_policy = 'all' WHERE enabled;
--> statement-breakpoint
ALTER TABLE chat_blocks ADD COLUMN id uuid NOT NULL DEFAULT uuidv7();
--> statement-breakpoint
CREATE UNIQUE INDEX chat_blocks_id_uidx ON chat_blocks(id);
--> statement-breakpoint
CREATE TABLE social_notification_preferences (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  new_follower boolean NOT NULL DEFAULT true,
  reply boolean NOT NULL DEFAULT true,
  author_update boolean NOT NULL DEFAULT true,
  revision integer NOT NULL,
  journal_sequence bigint NOT NULL,
  CONSTRAINT social_notification_preferences_state CHECK (revision > 0 AND journal_sequence > 0)
);

CREATE TABLE chat_preferences (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE TABLE chat_threads (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  user_low_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  user_high_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  requester_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  chart_public_id bigint,
  last_sequence integer NOT NULL DEFAULT 1,
  low_read_sequence integer NOT NULL DEFAULT 0,
  high_read_sequence integer NOT NULL DEFAULT 0,
  privacy_sequence bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_threads_participants_check CHECK (user_low_id COLLATE "C" < user_high_id COLLATE "C" AND requester_id IN (user_low_id, user_high_id)),
  CONSTRAINT chat_threads_state_check CHECK (status IN ('pending', 'accepted', 'rejected') AND last_sequence > 0 AND low_read_sequence BETWEEN 0 AND last_sequence AND high_read_sequence BETWEEN 0 AND last_sequence AND privacy_sequence >= 0 AND (chart_public_id IS NULL OR chart_public_id > 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX chat_threads_pair_uidx ON chat_threads(user_low_id, user_high_id);
--> statement-breakpoint
CREATE INDEX chat_threads_low_updated_idx ON chat_threads(user_low_id, updated_at);
--> statement-breakpoint
CREATE INDEX chat_threads_high_updated_idx ON chat_threads(user_high_id, updated_at);
--> statement-breakpoint
CREATE INDEX chat_threads_request_rate_idx ON chat_threads(requester_id, created_at);
--> statement-breakpoint
CREATE TABLE chat_messages (
  thread_id uuid NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  sequence integer NOT NULL,
  sender_id text NOT NULL,
  client_id uuid,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, sequence),
  CONSTRAINT chat_messages_contents_check CHECK (sequence > 0 AND char_length(text) BETWEEN 1 AND 2000 AND (client_id IS NOT NULL OR sequence = 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX chat_messages_retry_uidx ON chat_messages(thread_id, sender_id, client_id);
--> statement-breakpoint
CREATE TABLE chat_blocks (
  blocker_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  blocked_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  blocked boolean NOT NULL DEFAULT true,
  journal_sequence bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT chat_blocks_participants_check CHECK (blocker_id <> blocked_id AND journal_sequence > 0)
);
--> statement-breakpoint
CREATE INDEX chat_blocks_blocked_idx ON chat_blocks(blocked_id);
--> statement-breakpoint
CREATE TABLE chat_request_cutoffs (
  user_low_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  user_high_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  journal_sequence bigint NOT NULL,
  PRIMARY KEY (user_low_id, user_high_id),
  CONSTRAINT chat_request_cutoffs_pair_check CHECK (user_low_id COLLATE "C" < user_high_id COLLATE "C" AND journal_sequence > 0)
);
--> statement-breakpoint
CREATE INDEX chat_request_cutoffs_high_idx ON chat_request_cutoffs(user_high_id);
--> statement-breakpoint
CREATE TABLE chat_reports (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  thread_id uuid NOT NULL,
  message_sequence integer NOT NULL,
  reporter_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  reported_user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  reason text NOT NULL,
  evidence_text text NOT NULL,
  message_created_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by text REFERENCES "user"(id) ON DELETE SET NULL,
  resolution text,
  CONSTRAINT chat_reports_message_fk FOREIGN KEY (thread_id, message_sequence) REFERENCES chat_messages(thread_id, sequence) ON DELETE CASCADE,
  CONSTRAINT chat_reports_state_check CHECK (reporter_id <> reported_user_id AND char_length(reason) BETWEEN 1 AND 500 AND char_length(evidence_text) BETWEEN 1 AND 2000 AND (resolution IS NULL OR resolution IN ('dismissed', 'handled')) AND (resolved_at IS NULL) = (resolution IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX chat_reports_once_uidx ON chat_reports(thread_id, message_sequence, reporter_id);
--> statement-breakpoint
CREATE INDEX chat_reports_queue_idx ON chat_reports(resolved_at, created_at);
--> statement-breakpoint
CREATE INDEX chat_reports_reporter_idx ON chat_reports(reporter_id);
--> statement-breakpoint
CREATE INDEX chat_reports_target_idx ON chat_reports(reported_user_id);

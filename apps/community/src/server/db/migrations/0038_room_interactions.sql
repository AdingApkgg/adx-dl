ALTER TABLE room_messages
  ADD COLUMN reply_to_sequence integer,
  ADD COLUMN revision integer NOT NULL DEFAULT 1,
  ADD COLUMN edited_at timestamptz,
  ADD COLUMN initial_request_hash text,
  ADD CONSTRAINT room_messages_revision_check CHECK (revision > 0),
  ADD CONSTRAINT room_messages_reply_check CHECK (reply_to_sequence IS NULL OR reply_to_sequence < sequence);
--> statement-breakpoint
CREATE TABLE room_message_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_sequence integer NOT NULL REFERENCES room_messages(sequence) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  mentioned boolean NOT NULL,
  notify boolean NOT NULL,
  read_at timestamptz,
  CONSTRAINT room_message_recipients_unique UNIQUE (message_sequence, user_id)
);
--> statement-breakpoint
CREATE INDEX room_message_recipients_inbox ON room_message_recipients (user_id, message_sequence) WHERE notify;
--> statement-breakpoint
CREATE TABLE room_message_reactions (
  message_sequence integer NOT NULL REFERENCES room_messages(sequence) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (emoji IN ('👍', '❤️', '😂', '🎉', '👀', '🙏')),
  PRIMARY KEY (message_sequence, user_id, emoji)
);

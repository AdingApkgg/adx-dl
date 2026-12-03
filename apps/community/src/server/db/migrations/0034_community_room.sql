CREATE TABLE room_messages (
  sequence integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sender_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
  text text,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CONSTRAINT room_messages_text_check CHECK (
    (removed_at IS NULL AND text IS NOT NULL AND char_length(text) BETWEEN 1 AND 500)
    OR (removed_at IS NOT NULL AND text IS NULL)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX room_messages_client_uidx ON room_messages(sender_id,client_id);
--> statement-breakpoint
CREATE INDEX room_messages_sender_rate ON room_messages(sender_id,created_at);
--> statement-breakpoint
CREATE INDEX room_messages_visible_sequence ON room_messages(sequence) WHERE removed_at IS NULL;

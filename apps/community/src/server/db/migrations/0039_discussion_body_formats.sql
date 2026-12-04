ALTER TABLE discussion_topics
  ADD COLUMN body_format text NOT NULL DEFAULT 'limited_markdown',
  ADD CONSTRAINT discussion_topics_body_format CHECK (body_format IN ('limited_markdown', 'markdown'));
--> statement-breakpoint
ALTER TABLE discussion_messages
  ADD COLUMN body_format text NOT NULL DEFAULT 'plain',
  ADD CONSTRAINT discussion_messages_body_format CHECK (body_format IN ('plain', 'markdown'));
--> statement-breakpoint
ALTER TABLE room_messages
  ADD COLUMN body_format text NOT NULL DEFAULT 'plain',
  ADD CONSTRAINT room_messages_body_format CHECK (body_format IN ('plain', 'markdown'));
--> statement-breakpoint
ALTER TABLE room_messages ALTER COLUMN body_format SET DEFAULT 'markdown';

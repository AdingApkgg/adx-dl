CREATE TABLE community_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('bug', 'suggestion', 'survey')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'planned', 'in_progress', 'resolved', 'closed')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  response text NOT NULL DEFAULT '' CHECK (char_length(response) <= 2000),
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  hidden boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  CHECK (kind <> 'survey' OR status IN ('open', 'closed'))
);
--> statement-breakpoint
CREATE INDEX community_feedback_public_page_idx
  ON community_feedback (created_at DESC, id DESC) WHERE NOT hidden;
--> statement-breakpoint
CREATE INDEX community_feedback_author_idx ON community_feedback (author_id);
--> statement-breakpoint
CREATE INDEX community_feedback_title_idx
  ON community_feedback (kind, lower(title)) WHERE NOT hidden AND kind <> 'survey';
--> statement-breakpoint
CREATE TABLE community_survey_responses (
  feedback_id uuid NOT NULL REFERENCES community_feedback (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  answers jsonb NOT NULL,
  PRIMARY KEY (feedback_id, user_id)
);
--> statement-breakpoint
CREATE INDEX community_survey_responses_user_idx ON community_survey_responses (user_id);

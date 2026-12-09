CREATE TABLE play_settings_backups (
  user_id text PRIMARY KEY REFERENCES "user" (id) ON DELETE CASCADE,
  speed double precision NOT NULL,
  volume double precision NOT NULL,
  hit_volume double precision NOT NULL,
  guide_volume double precision NOT NULL,
  brightness double precision NOT NULL,
  line text NOT NULL,
  feedback boolean NOT NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT play_settings_backups_values_check CHECK (
    speed BETWEEN 1 AND 10 AND volume BETWEEN 0 AND 100 AND hit_volume BETWEEN 0 AND 100
    AND guide_volume BETWEEN 0 AND 100 AND brightness BETWEEN 0 AND 40
    AND line IN ('simple', 'noLine', 'blind')
  )
);

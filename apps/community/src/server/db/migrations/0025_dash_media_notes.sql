CREATE TABLE dash_media_notes (
  key text PRIMARY KEY CHECK (key ~ '^[a-f0-9]{64}\.[a-z0-9]{2,5}$'),
  note text NOT NULL CHECK (char_length(note) <= 1000)
);

CREATE TABLE "chart_direct_uploads" (
  "owner_id" text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "id" uuid NOT NULL,
  "fingerprint" text NOT NULL,
  "snapshot" jsonb NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);

CREATE TABLE chart_upload_quotas (
  user_id text PRIMARY KEY REFERENCES "user" (id) ON DELETE CASCADE,
  quota_bytes bigint NOT NULL CHECK (quota_bytes between 0 and 9007199254740991)
);

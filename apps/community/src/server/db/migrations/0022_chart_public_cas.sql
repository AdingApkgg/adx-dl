ALTER TABLE chart_versions ALTER COLUMN preview_derivative_id DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE chart_versions ADD COLUMN cas_manifest jsonb;
--> statement-breakpoint
ALTER TABLE chart_versions ADD COLUMN browser_draft_id uuid;
--> statement-breakpoint
ALTER TABLE chart_versions ADD COLUMN browser_draft_owner_id text;
--> statement-breakpoint
ALTER TABLE chart_versions ADD COLUMN browser_draft_fingerprint text;
--> statement-breakpoint
ALTER TABLE chart_versions DROP CONSTRAINT chart_versions_live_source_check;
--> statement-breakpoint
ALTER TABLE chart_versions ADD CONSTRAINT chart_versions_live_source_check
CHECK (deleted_at IS NOT NULL OR cas_manifest IS NOT NULL OR (source_file_id IS NOT NULL AND preview_derivative_id IS NOT NULL));
--> statement-breakpoint
ALTER TABLE chart_versions ADD CONSTRAINT chart_versions_browser_draft_check
CHECK ((browser_draft_id IS NULL AND browser_draft_owner_id IS NULL AND browser_draft_fingerprint IS NULL)
   OR (browser_draft_id IS NOT NULL AND browser_draft_owner_id IS NOT NULL AND browser_draft_fingerprint IS NOT NULL AND browser_draft_fingerprint ~ '^[a-f0-9]{64}$'));
--> statement-breakpoint
CREATE UNIQUE INDEX chart_versions_browser_draft_uidx ON chart_versions(browser_draft_owner_id, browser_draft_id);
--> statement-breakpoint
ALTER TABLE chart_versions ADD CONSTRAINT chart_versions_cas_manifest_shape_check
CHECK (cas_manifest IS NULL OR coalesce(
  jsonb_typeof(cas_manifest) = 'object'
  AND cas_manifest->'format' = '1'::jsonb
  AND jsonb_typeof(cas_manifest->'files') = 'array'
  AND jsonb_typeof(cas_manifest->'preview') = 'array',
  false));

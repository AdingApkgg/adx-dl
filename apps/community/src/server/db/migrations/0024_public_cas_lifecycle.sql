CREATE TABLE public_cas_objects (
  key text PRIMARY KEY CHECK (key ~ '^[a-f0-9]{64}\.[a-z0-9]{2,5}$'),
  claimed_until timestamptz NOT NULL,
  retry_after timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX public_cas_objects_sweep_idx ON public_cas_objects (greatest(claimed_until, retry_after), key);
--> statement-breakpoint
INSERT INTO public_cas_objects (key, claimed_until)
SELECT DISTINCT asset->>'key', clock_timestamp() + interval '20 minutes'
FROM chart_versions v
CROSS JOIN LATERAL jsonb_array_elements((v.cas_manifest->'files') || (v.cas_manifest->'preview')) asset
WHERE asset->>'key' IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO public_cas_objects (key, claimed_until)
SELECT key, clock_timestamp() + interval '20 minutes'
FROM avatar_cas_objects
CROSS JOIN LATERAL (VALUES (webp_sha256 || '.webp'), (avif_sha256 || '.avif')) AS objects(key)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE INDEX chart_versions_cas_files_live_idx ON chart_versions
USING gin ((cas_manifest->'files') jsonb_path_ops) WHERE deleted_at IS NULL AND cas_manifest IS NOT NULL;
--> statement-breakpoint
CREATE INDEX chart_versions_cas_preview_live_idx ON chart_versions
USING gin ((cas_manifest->'preview') jsonb_path_ops) WHERE deleted_at IS NULL AND cas_manifest IS NOT NULL;

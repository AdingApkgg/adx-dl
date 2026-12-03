ALTER TABLE "profiles"
  ADD COLUMN "live_country" boolean NOT NULL DEFAULT false,
  ADD COLUMN "live_os" boolean NOT NULL DEFAULT false,
  ADD COLUMN "live_browser" boolean NOT NULL DEFAULT false,
  ADD COLUMN "live_location_precision" text NOT NULL DEFAULT 'country',
  ADD COLUMN "live_profile_revision" integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT "profiles_live_location_precision_check"
    CHECK ("live_location_precision" IN ('country', 'region', 'city'));

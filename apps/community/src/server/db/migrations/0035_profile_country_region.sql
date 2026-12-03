ALTER TABLE "profiles" ADD COLUMN "country_region" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "show_country_region" boolean NOT NULL DEFAULT false;

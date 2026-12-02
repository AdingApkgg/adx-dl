import { sql } from "drizzle-orm";
import type { StorageContext } from "./contracts";

export function legacyStorageOffline(input: Record<string, string | undefined> = process.env) {
  const value = input.STORAGE_LEGACY_OFFLINE;
  if (value && value !== "0" && value !== "1") throw new Error("STORAGE_LEGACY_OFFLINE_INVALID");
  return value === "1";
}

/** Keep the legacy namespace recoverable, while proving that current site traffic no longer reads it. */
export async function assertLegacyStorageCanStop(db: StorageContext["db"]) {
  const [row] = (await db.execute<{ ready: boolean }>(sql`
    select not (
      exists (select 1 from chart_versions v join charts c on c.id=v.chart_id
        where v.cas_manifest is null and v.deleted_at is null and c.deleted_at is null)
      or exists (select 1 from user_avatars a join "user" u on u.id=a.user_id
        where u.status='active' and a.file_id is not null and a.suspended_at is null)
      or exists (select 1 from upload_sessions where state in ('receiving','processing'))
      or exists (select 1 from upload_attempts where state in ('writing','deleting'))
      or exists (select 1 from blobs where lease_until is not null or state='deleting')
      or exists (select 1 from derived_objects where lease_until is not null or state='deleting')
      or exists (select 1 from blob_derivatives where lease_until is not null)
      or exists (select 1 from storage_quarantine where state='deleting' or delete_uncertain)
    ) as ready`)).rows;
  if (!row?.ready) throw new Error("STORAGE_LEGACY_REFERENCES_REMAIN");
}

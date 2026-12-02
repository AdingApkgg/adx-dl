import { Client } from "pg";
import { readPublicCasManifest } from "../backup/public-cas-bundle";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");
const db = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 });
await db.connect();
try {
  await db.query("begin isolation level repeatable read read only");
  await db.query("set local statement_timeout = '15s'");
  const result = await db.query(`
    select
      (select count(*)::int from chart_publications p join chart_versions v on v.id=p.version_id
        where v.cas_manifest is null) as legacy_public_charts,
      (select count(*)::int from chart_versions v join charts c on c.id=v.chart_id
        where v.deleted_at is null and v.cas_manifest is null and c.deleted_at is null) as live_legacy_versions,
      (select count(*)::int from user_avatars a join "user" u on u.id=a.user_id
        where u.status='active' and a.file_id is not null and a.suspended_at is null) as legacy_avatar_selections,
      (select count(*)::int from upload_sessions where state in ('receiving','processing')) as active_uploads,
      (select count(*)::int from media_publications where state='revoking') as revoking_media,
      (select count(*)::int from media_purge_requests where state in ('pending','failed','running')) as pending_media_purges,
      (select count(*)::int from blobs where state='ready') as legacy_backup_originals,
      (select count(*)::int from pgboss.job where name in ('storage.dead','media.purge.dead')) as dead_media_jobs`);
  const objects = await readPublicCasManifest(db);
  await db.query("commit");
  console.log(JSON.stringify({
    ...result.rows[0],
    currentB2Keys: objects.length,
    currentB2Bytes: objects.reduce((size, object) => size + object.size, 0),
  }));
} finally {
  await db.end();
}

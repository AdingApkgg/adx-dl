import { join } from "node:path";
import type { Client } from "pg";
import { verifiedCasManifest, type CasChartManifest } from "../../src/server/charts/cas-manifest";
import { publicCasKey, publicCasMime, publicCasUrl, type PublicCasStore } from "../../src/server/storage/public-cas";

export type PublicCasEntry = { key: string; sha256: string; size: number };
export type StoredPublicCasEntry = PublicCasEntry & { mime: string };

export function validPublicCasEntry(entry: StoredPublicCasEntry) {
  try {
    return !!entry && typeof entry.sha256 === "string" && typeof entry.mime === "string"
      && Number.isSafeInteger(entry.size) && entry.size > 0 && entry.size <= 128 * 1024 * 1024
      && publicCasMime(entry.key) === entry.mime.split(";", 1)[0] && entry.key.slice(0, 64) === entry.sha256;
  } catch {
    return false;
  }
}

export async function readPublicCasManifest(db: Client): Promise<PublicCasEntry[]> {
  const result = new Map<string, PublicCasEntry>();
  function keep(key: string, sha256: string, size: number) {
    publicCasUrl(key);
    const previous = result.get(key);
    if (previous && (previous.size !== size || previous.sha256 !== sha256)) throw new Error("CAS_MANIFEST_CONFLICT");
    result.set(key, { key, sha256, size });
  }
  const charts = await db.query<{ cas_manifest: CasChartManifest }>(`
    select v.cas_manifest from chart_publications p
    join charts c on c.id=p.chart_id
    join chart_versions v on v.chart_id=c.id and v.id=p.version_id
    left join "user" u on u.id=c.owner_id
    where v.cas_manifest is not null and c.deleted_at is null and v.deleted_at is null
      and (c.owner_id is null or u.status='active')
      and not exists (select 1 from chart_moderations m where m.chart_id=c.id)
      and not exists (select 1 from blob_blocks b where b.sha256=v.cas_manifest->>'archiveSha256'
        or exists (select 1 from jsonb_array_elements(v.cas_manifest->'files') f where f->>'sha256'=b.sha256)
        or exists (select 1 from jsonb_array_elements(v.cas_manifest->'preview') f where f->>'sha256'=b.sha256))`);
  for (const row of charts.rows) {
    const manifest = verifiedCasManifest(row.cas_manifest);
    for (const file of [...manifest.files, ...manifest.preview])
      if (file.key) keep(file.key, file.sha256, file.size);
  }
  const avatars = await db.query<{ webp_sha256: string; webp_size: string; avif_sha256: string; avif_size: string }>(`
    select o.webp_sha256,o.webp_size,o.avif_sha256,o.avif_size from avatar_cas a
    join avatar_cas_objects o on o.id=a.object_id
    join "user" u on u.id=a.user_id and u.status='active'
    where not exists (select 1 from blob_blocks b where b.sha256 in (a.source_sha256,o.webp_sha256,o.avif_sha256))`);
  for (const row of avatars.rows) {
    keep(publicCasKey(row.webp_sha256, "image/webp"), row.webp_sha256, Number(row.webp_size));
    keep(publicCasKey(row.avif_sha256, "image/avif"), row.avif_sha256, Number(row.avif_size));
  }
  return [...result.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** Backup needs only the public bytes of keys already selected by the database snapshot. */
export async function openPublicCasBackup(entry: PublicCasEntry, signal: AbortSignal) {
  const response = await fetch(publicCasUrl(entry.key), {
    credentials: "omit", redirect: "error", signal,
  });
  const mime = response.headers.get("content-type")?.split(";", 1)[0] ?? "";
  if (response.status !== 200 || !response.body || !validPublicCasEntry({ ...entry, mime })) {
    await response.body?.cancel();
    throw new Error("STORAGE_PUBLIC_CAS_MISMATCH");
  }
  return { body: response.body, mime };
}

/** Restore only current references after replay, when more recent withdrawal and deletion facts have taken effect. */
export async function restorePublicCasBundle(
  store: PublicCasStore | undefined, current: PublicCasEntry[], entries: StoredPublicCasEntry[], bundle: string,
) {
  if (!current.length) return;
  if (!store) throw new Error("STORAGE_PUBLIC_CAS_CONFIG_REQUIRED");
  const objects = new Map(entries.map(entry => [entry.key, entry]));
  for (const entry of current) {
    const signal = AbortSignal.timeout(120_000);
    const existing = await store.head({ key: entry.key, signal });
    if (existing?.size === entry.size && existing.sha256 === entry.sha256) continue;
    const saved = objects.get(entry.key);
    if (!saved || saved.size !== entry.size || saved.sha256 !== entry.sha256)
      throw new Error("STORAGE_PUBLIC_CAS_BACKUP_MISSING");
    await store.put({ body: Bun.file(join(bundle, "public-cas", entry.key)),
      sha256: entry.sha256, mime: saved.mime, sourcePath: entry.key, signal });
    const restored = await store.head({ key: entry.key, signal });
    if (restored?.size !== entry.size || restored.sha256 !== entry.sha256)
      throw new Error("STORAGE_PUBLIC_CAS_RESTORE_FAILED");
  }
}

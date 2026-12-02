import { sql } from "drizzle-orm";
import type { DashMediaDetail, DashMediaItem, DashMediaKind, DashMediaPage } from "@/shared/dash-media";
import { publicCasChartAllowed } from "../charts/publication";
import type { Db } from "../db/client";
import { compactAvatarAllowed } from "../storage/avatar-cas-queries";
import { PUBLIC_CAS_BUCKET, publicCasMime, publicCasUrl } from "../storage/public-cas";
import { dashQueryRows } from "./dash";

const pageSize = 24;

function mediaReferences(db: Db, key?: string) {
  const asset = key ? JSON.stringify([{ key }]) : null;
  const chartMatch = asset ? sql`(
    chart_versions.cas_manifest->'files' @> ${asset}::jsonb
    or chart_versions.cas_manifest->'preview' @> ${asset}::jsonb
  )` : sql`true`;
  return sql`with published as (
    select chart_versions.cas_manifest as manifest, chart_publications.title, chart_versions.created_at,
      chart_public_ids.public_id::text as owner_id
    from chart_publications
    join charts on charts.id = chart_publications.chart_id
    join chart_versions on chart_versions.id = chart_publications.version_id
    join chart_public_ids on chart_public_ids.chart_id = charts.id
    left join "user" on "user".id = charts.owner_id
    where ${publicCasChartAllowed()} and ${chartMatch}
  ), refs as (
    select file->>'key' as key, 'chart-file' as kind, file->>'path' as name,
      published.title as owner, (file->>'size')::bigint as size, published.created_at,
      'chart' as owner_type, published.owner_id, published.owner_id as public_id,
      file->>'path' as use_label
    from published cross join lateral jsonb_array_elements(manifest->'files') file
    where ${key ? sql`file->>'key' = ${key}` : sql`true`}
    union all
    select asset->>'key', 'preview', published.title || ' · ' || (asset->>'role'),
      published.title, (asset->>'size')::bigint, published.created_at,
      'chart', published.owner_id, published.owner_id, asset->>'role'
    from published cross join lateral jsonb_array_elements(manifest->'preview') asset
    where ${key ? sql`asset->>'key' = ${key}` : sql`true`}
    union all
    select object.key, 'avatar', "user".name || ' · ' || object.format,
      "user".name, object.size, avatar_cas_objects.created_at,
      'user', "user".id, user_public_ids.public_id::text, object.format
    from avatar_cas
    join avatar_cas_objects on avatar_cas_objects.id = avatar_cas.object_id
    join user_avatars on user_avatars.user_id = avatar_cas.user_id
    join "user" on "user".id = avatar_cas.user_id
    left join user_public_ids on user_public_ids.user_id = "user".id
      and user_public_ids.journal_sequence <= (select exported_sequence from storage_journal_progress where id = 'global')
    cross join lateral (values
      (avatar_cas_objects.webp_sha256 || '.webp', avatar_cas_objects.webp_size, 'WebP'),
      (avatar_cas_objects.avif_sha256 || '.avif', avatar_cas_objects.avif_size, 'AVIF')
    ) object(key, size, format)
    where ${compactAvatarAllowed(db)} and ${key ? sql`object.key = ${key}` : sql`true`}
  )`;
}

export async function dashMedia(
  db: Db,
  filter: { q?: string; kind?: DashMediaKind; page: number },
): Promise<DashMediaPage> {
  const search = filter.q ? sql`(
    strpos(lower(ref.name), lower(${filter.q})) > 0
    or strpos(lower(ref.key), lower(${filter.q})) > 0
    or strpos(lower(ref.owner), lower(${filter.q})) > 0
  )` : sql`true`;
  const kind = filter.kind ? sql`ref.kind = ${filter.kind}` : sql`true`;
  const rows = await dashQueryRows<Pick<DashMediaItem, "key" | "name" | "size" | "createdAt" | "kinds" | "referenceCount">>(db, sql`
    ${mediaReferences(db)}
    select ref.key, array_agg(distinct ref.kind order by ref.kind) as kinds,
      min(ref.name) filter (where ${kind} and ${search}) as name,
      max(ref.size)::float8 as size,
      count(distinct (ref.owner_type, ref.owner_id))::int as "referenceCount",
      to_char(max(ref.created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "createdAt"
    from refs ref
    where ref.key is not null
    group by ref.key
    having bool_or(${kind} and ${search})
    order by max(ref.created_at) desc, ref.key
    limit ${pageSize + 1} offset ${(filter.page - 1) * pageSize}
  `);
  return {
    items: rows.slice(0, pageSize).map(row => ({
      ...row,
      sha256: row.key.slice(0, 64),
      mime: publicCasMime(row.key),
      bucket: PUBLIC_CAS_BUCKET,
      url: publicCasUrl(row.key),
    })),
    hasNext: rows.length > pageSize,
  };
}

export async function dashMediaDetail(db: Db, key: string, page: number): Promise<DashMediaDetail | null> {
  const [row] = await dashQueryRows<Omit<DashMediaDetail, "hasNext">>(db, sql`
    ${mediaReferences(db, key)}, owners as (
      select owner_type, owner_id, public_id, min(owner) as name,
        jsonb_agg(distinct jsonb_build_object('kind', kind, 'label', use_label)) as uses
      from refs group by owner_type, owner_id, public_id
    ), reference_page as (
      select * from owners order by owner_type, name, owner_id
      limit ${pageSize + 1} offset ${(page - 1) * pageSize}
    )
    select ${key}::text as key, min(refs.name) as name,
      coalesce((select note from dash_media_notes where key = ${key}), '') as note,
      (select count(*)::int from owners) as "referenceCount",
      coalesce((select jsonb_agg(jsonb_build_object(
        'kind', p.owner_type, 'name', p.name, 'publicId', p.public_id, 'uses', p.uses
      ) order by p.owner_type, p.name, p.owner_id) from reference_page p), '[]'::jsonb) as "references"
    from refs having count(*) > 0
  `);
  return row ? { ...row, hasNext: row.references.length > pageSize, references: row.references.slice(0, pageSize) } : null;
}

export async function saveDashMediaNote(db: Db, key: string, note: string) {
  const [row] = await dashQueryRows<{ note: string }>(db, sql`
    ${mediaReferences(db, key)}
    insert into dash_media_notes (key, note)
    select ${key}, ${note} where exists (select 1 from refs)
    on conflict (key) do update set note = excluded.note
    returning note
  `);
  return row ?? null;
}

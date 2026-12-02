import { sql } from "drizzle-orm";
import type { DashMediaDetail, DashMediaFilter, DashMediaItem, DashMediaPage } from "@/shared/dash-media";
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
  return sql`with chart_sources as (
    select chart_versions.cas_manifest as manifest, coalesce(chart_publications.title, charts.title) as title,
      chart_versions.created_at, charts.id::text as owner_id, chart_public_ids.public_id::text as public_id,
      coalesce(chart_publications.chart_id is not null and chart_public_ids.chart_id is not null
        and ${publicCasChartAllowed()}, false) as is_public
    from chart_versions
    join charts on charts.id = chart_versions.chart_id
    left join chart_publications on chart_publications.chart_id = charts.id
      and chart_publications.version_id = chart_versions.id
    left join chart_public_ids on chart_public_ids.chart_id = charts.id
    left join "user" on "user".id = charts.owner_id
    where charts.deleted_at is null and chart_versions.deleted_at is null
      and chart_versions.cas_manifest is not null and ${chartMatch}
  ), refs as (
    select file->>'key' as key, 'chart-file' as kind, file->>'path' as name,
      chart_sources.title as owner, (file->>'size')::bigint as size, chart_sources.created_at,
      'chart' as owner_type, chart_sources.owner_id, chart_sources.public_id,
      file->>'path' as use_label, chart_sources.is_public
    from chart_sources cross join lateral jsonb_array_elements(manifest->'files') file
    where ${key ? sql`file->>'key' = ${key}` : sql`true`}
    union all
    select asset->>'key', 'preview', chart_sources.title || ' · ' || (asset->>'role'),
      chart_sources.title, (asset->>'size')::bigint, chart_sources.created_at,
      'chart', chart_sources.owner_id, chart_sources.public_id, asset->>'role', chart_sources.is_public
    from chart_sources cross join lateral jsonb_array_elements(manifest->'preview') asset
    where ${key ? sql`asset->>'key' = ${key}` : sql`true`}
    union all
    select object.key, 'avatar', "user".name || ' · ' || object.format,
      "user".name, object.size, avatar_cas_objects.created_at,
      'user', "user".id, user_public_ids.public_id::text, object.format,
      coalesce(user_avatars.user_id is not null and ${compactAvatarAllowed(db)}, false)
    from avatar_cas
    join avatar_cas_objects on avatar_cas_objects.id = avatar_cas.object_id
    left join user_avatars on user_avatars.user_id = avatar_cas.user_id
    join "user" on "user".id = avatar_cas.user_id
    left join user_public_ids on user_public_ids.user_id = "user".id
      and user_public_ids.journal_sequence <= (select exported_sequence from storage_journal_progress where id = 'global')
    cross join lateral (values
      (avatar_cas_objects.webp_sha256 || '.webp', avatar_cas_objects.webp_size, 'WebP'),
      (avatar_cas_objects.avif_sha256 || '.avif', avatar_cas_objects.avif_size, 'AVIF')
    ) object(key, size, format)
    where ${key ? sql`object.key = ${key}` : sql`true`}
  )`;
}

export async function dashMedia(
  db: Db,
  filter: DashMediaFilter & { page: number },
): Promise<DashMediaPage> {
  const search = filter.q ? sql`(
    strpos(lower(ref.name), lower(${filter.q})) > 0
    or strpos(lower(ref.key), lower(${filter.q})) > 0
    or strpos(lower(ref.owner), lower(${filter.q})) > 0
    or strpos(lower(coalesce(n.note, '')), lower(${filter.q})) > 0
  )` : sql`true`;
  const kind = filter.kind ? sql`ref.kind = ${filter.kind}` : sql`true`;
  const hasNote = sql`coalesce(n.note, '') <> ''`;
  const notes = filter.notes === "present" ? hasNote : filter.notes === "absent" ? sql`not (${hasNote})` : sql`true`;
  const order = filter.sort === "references" ? sql`"referenceCount" desc,`
    : filter.sort === "size" ? sql`size desc,` : sql.empty();
  const rows = await dashQueryRows<Pick<DashMediaItem, "key" | "name" | "size" | "createdAt" | "kinds" | "referenceCount" | "note">>(db, sql`
    ${mediaReferences(db)}
    select ref.key, array_agg(distinct ref.kind order by ref.kind) filter (where ref.is_public) as kinds,
      min(ref.name) filter (where ref.is_public and ${kind} and ${search}) as name,
      (max(ref.size) filter (where ref.is_public))::float8 as size,
      count(distinct (ref.owner_type, ref.owner_id))::int as "referenceCount",
      coalesce(n.note, '') as note,
      to_char((max(ref.created_at) filter (where ref.is_public)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "createdAt"
    from refs ref left join dash_media_notes n on n.key = ref.key
    where ref.key is not null and ${notes}
    group by ref.key, n.note
    having bool_or(ref.is_public and ${kind} and ${search})
    order by ${order} max(ref.created_at) filter (where ref.is_public) desc, ref.key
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
      select owner_type, owner_id, max(public_id) filter (where is_public) as public_id, min(owner) as name,
        jsonb_agg(distinct jsonb_build_object('kind', kind, 'label', use_label)) as uses
      from refs group by owner_type, owner_id
    ), reference_page as (
      select * from owners order by owner_type, name, owner_id
      limit ${pageSize + 1} offset ${(page - 1) * pageSize}
    )
    select ${key}::text as key, min(refs.name) filter (where is_public) as name,
      coalesce((select note from dash_media_notes where key = ${key}), '') as note,
      (select count(*)::int from owners) as "referenceCount",
      coalesce((select jsonb_agg(jsonb_build_object(
        'kind', p.owner_type, 'name', p.name, 'publicId', p.public_id, 'uses', p.uses
      ) order by p.owner_type, p.name, p.owner_id) from reference_page p), '[]'::jsonb) as "references"
    from refs having bool_or(is_public)
  `);
  return row ? { ...row, hasNext: row.references.length > pageSize, references: row.references.slice(0, pageSize) } : null;
}

export async function saveDashMediaNote(db: Db, key: string, note: string) {
  const [row] = await dashQueryRows<{ note: string }>(db, sql`
    ${mediaReferences(db, key)}
    insert into dash_media_notes (key, note)
    select ${key}, ${note} where exists (select 1 from refs where is_public)
    on conflict (key) do update set note = excluded.note
    returning note
  `);
  return row ?? null;
}

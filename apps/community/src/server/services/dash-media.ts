import { sql } from "drizzle-orm";
import type { DashMediaItem, DashMediaKind, DashMediaPage } from "@/shared/dash-media";
import { publicCasChartAllowed } from "../charts/publication";
import type { Db } from "../db/client";
import { compactAvatarAllowed } from "../storage/avatar-cas-queries";
import { PUBLIC_CAS_BUCKET, publicCasMime, publicCasUrl } from "../storage/public-cas";
import { readDashRows } from "./dash";

const pageSize = 24;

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
  const rows = await readDashRows<Pick<DashMediaItem, "key" | "name" | "size" | "createdAt" | "kinds">>(db, sql`
    with published as (
      select chart_versions.cas_manifest as manifest, chart_publications.title, chart_versions.created_at
      from chart_publications
      join charts on charts.id = chart_publications.chart_id
      join chart_versions on chart_versions.id = chart_publications.version_id
      join chart_public_ids on chart_public_ids.chart_id = charts.id
      left join "user" on "user".id = charts.owner_id
      where ${publicCasChartAllowed()}
    ), refs as (
      select file->>'key' as key, 'chart-file' as kind, file->>'path' as name,
        published.title as owner, (file->>'size')::bigint as size, published.created_at
      from published cross join lateral jsonb_array_elements(manifest->'files') file
      union all
      select asset->>'key', 'preview', published.title || ' · ' || (asset->>'role'),
        published.title, (asset->>'size')::bigint, published.created_at
      from published cross join lateral jsonb_array_elements(manifest->'preview') asset
      union all
      select object.key, 'avatar', "user".name || ' · ' || object.format,
        "user".name, object.size, avatar_cas_objects.created_at
      from avatar_cas
      join avatar_cas_objects on avatar_cas_objects.id = avatar_cas.object_id
      join user_avatars on user_avatars.user_id = avatar_cas.user_id
      join "user" on "user".id = avatar_cas.user_id
      cross join lateral (values
        (avatar_cas_objects.webp_sha256 || '.webp', avatar_cas_objects.webp_size, 'WebP'),
        (avatar_cas_objects.avif_sha256 || '.avif', avatar_cas_objects.avif_size, 'AVIF')
      ) object(key, size, format)
      where ${compactAvatarAllowed(db)}
    )
    select ref.key, array_agg(distinct ref.kind order by ref.kind) as kinds,
      min(ref.name) filter (where ${kind} and ${search}) as name,
      max(ref.size)::float8 as size,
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

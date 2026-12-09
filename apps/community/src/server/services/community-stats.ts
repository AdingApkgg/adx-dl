import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { type ChartPlayInput, type ChartStats, type CommunityStats, type DashStats, type LeaderboardMetric, type LeaderboardRanking, leaderboardMetrics, type StatMetric } from "@/shared/community-stats";
import { publicChartAllowed, publicChartVisibilityQuery } from "../charts/publication";
import type { Db } from "../db/client";
import { chartPublications, chartPublicIds, charts, chartVersions } from "../db/schema";
import type { DbTransaction } from "../storage/contracts";
import { dashQueryRows } from "./dash";
import { withSocialUser } from "./social-page";

const today = sql`(now() at time zone 'UTC')::date`;
type Reader = Db | DbTransaction;
function catalog(db: Reader, publicIds?: string[], filter?: SQL) {
  return publicChartVisibilityQuery(db.select({
    chartId: sql<string>`${charts.id}`.as("chart_id"),
    publicId: sql<string>`${chartPublicIds.publicId}`.as("public_id"),
    title: chartPublications.title,
  }).from(chartPublications).$dynamic())
    .where(and(publicChartAllowed(), publicIds ? inArray(chartPublicIds.publicId, publicIds.map(BigInt)) : undefined, filter));
}
function metricColumn(metric: LeaderboardMetric) {
  if (!leaderboardMetrics.includes(metric)) throw new Error("Invalid engagement metric");
  return sql.identifier(metric);
}

const measured = sql`
  coalesce(d.views, 0)::float8 as views, coalesce(d.downloads, 0)::float8 as downloads,
  coalesce(l.likes, 0)::float8 as likes, coalesce(f.favorites, 0)::float8 as favorites
`;

export async function recordChartActivity(db: Db, metric: "views" | "downloads", publicIds: string[]) {
  if (!publicIds.length) return;
  const column = metricColumn(metric);
  await db.execute(sql`
    insert into chart_daily_stats (day, chart_id, ${column})
    select ${today}, chart_id, 1 from (${catalog(db, [...new Set(publicIds)])}) published order by chart_id
    on conflict (day, chart_id) do update set ${column} = chart_daily_stats.${column} + 1
  `);
}

// Completion is reported by the player; only the eligible public version may affect the aggregate.
export async function recordChartPlay(db: Db, { publicId, versionId, difficulty }: ChartPlayInput): Promise<boolean> {
  const eligible = catalog(db, [publicId], and(eq(chartPublications.versionId, versionId), sql`
    ${chartVersions.summary} @? 'strict $.audio ? (@.size > 0 && @.mime like_regex "^audio/")'
    and jsonb_path_exists(${chartVersions.summary},
      'strict $.difficulties[*] ? (@.difficulty == $difficulty && @.previewSupported == true && @.noteCount > 0)',
      jsonb_build_object('difficulty', ${difficulty}::int), true)
    and (${chartVersions.casManifest} is null or ${chartVersions.casManifest}->'preview' @> jsonb_build_array(
      jsonb_build_object('role', 'audio', 'mime', ${chartVersions.summary}->'audio'->'mime',
        'size', ${chartVersions.summary}->'audio'->'size')))
  `));
  const { rowCount } = await db.execute(sql`
    insert into chart_daily_stats (day, chart_id, plays)
    select ${today}, chart_id, 1 from (${eligible}) published
    on conflict (day, chart_id) do update set plays = chart_daily_stats.plays + 1
  `);
  return rowCount === 1;
}

export async function incrementEngagement(tx: DbTransaction, chartId: string, metric: "likes" | "favorites") {
  const column = metricColumn(metric);
  await tx.execute(sql`
    insert into chart_daily_stats (day, chart_id, ${column}) values (${today}, ${chartId}::uuid, 1)
    on conflict (day, chart_id) do update set ${column} = chart_daily_stats.${column} + 1
  `);
}

export async function chartStats(db: Db, publicId: string, viewer?: string): Promise<ChartStats | null> {
  const found = await db.execute<ChartStats>(sql`
    with published as (${catalog(db, [publicId])})
    select ${measured},
      exists(select 1 from chart_likes where chart_id = p.chart_id and user_id = ${viewer ?? null}::text) as liked
    from published p
    cross join lateral (
      select sum(views) as views, sum(downloads) as downloads from chart_daily_stats where chart_id = p.chart_id
    ) d
    cross join lateral (select count(*) as likes from chart_likes where chart_id = p.chart_id) l
    cross join lateral (select count(*) as favorites from chart_favorites where chart_id = p.chart_id) f
  `);
  return found.rows[0] ?? null;
}

export async function setChartLike(db: Db, actor: string, publicId: string, liked: boolean) {
  return withSocialUser(db, actor, async tx => {
    // Unlike may clean up a like even after the chart is withdrawn.
    const [chart] = liked ? await catalog(tx, [publicId]) : await tx.select({ chartId: chartPublicIds.chartId })
      .from(chartPublicIds).where(eq(chartPublicIds.publicId, BigInt(publicId)));
    if (!chart) return null;
    if (liked) {
      const { rows } = await tx.execute(sql`
        insert into chart_likes (chart_id, user_id) values (${chart.chartId}::uuid, ${actor})
        on conflict do nothing returning 1
      `);
      if (rows.length) await incrementEngagement(tx, chart.chartId, "likes");
    } else {
      await tx.execute(sql`delete from chart_likes where chart_id = ${chart.chartId}::uuid and user_id = ${actor}`);
    }
    const [total] = (await tx.execute<{ likes: number }>(sql`
      select count(*)::float8 as likes from chart_likes where chart_id = ${chart.chartId}::uuid
    `)).rows;
    return { liked, likes: total.likes };
  });
}

function chartTotals(db: Db, includePlays = false) {
  return sql`
    with published as materialized (${catalog(db)}),
    d as (select chart_id, sum(views) as views, sum(downloads) as downloads
      ${includePlays ? sql`, sum(plays) as plays` : sql.empty()}
      from chart_daily_stats join published using (chart_id) group by chart_id),
    l as (select chart_id, count(*) as likes from chart_likes join published using (chart_id) group by chart_id),
    f as (select chart_id, count(*) as favorites from chart_favorites join published using (chart_id) group by chart_id),
    chart_totals as materialized (
      select p.chart_id, p.public_id, p.title, ${measured}
        ${includePlays ? sql`, coalesce(d.plays, 0)::float8 as plays` : sql.empty()}
      from published p
      left join d using (chart_id) left join l using (chart_id) left join f using (chart_id)
    )
  `;
}

function totalsQuery(db: Db) {
  return sql`
    ${chartTotals(db)}
    select count(*)::int as charts, coalesce(sum(views), 0) as views, coalesce(sum(downloads), 0) as downloads,
      coalesce(sum(likes), 0) as likes, coalesce(sum(favorites), 0) as favorites,
      coalesce((select jsonb_agg(r) from (
        select public_id::text as "publicId", title, views, downloads, likes, favorites from chart_totals
        where downloads > 0
        order by downloads desc, views desc, likes desc, favorites desc, public_id limit 10
      ) r), '[]'::jsonb) as top from chart_totals
  `;
}
export async function publicCommunityStats(db: Db): Promise<CommunityStats> {
  const [totals] = (await db.execute<CommunityStats>(totalsQuery(db))).rows;
  return totals;
}

function trendSeries(days: number) {
  const start = sql`(${today} - ${days - 1}::int)`;
  return sql`
    select to_char(s.day, 'YYYY-MM-DD') as day, coalesce(sum(d.views), 0)::float8 as views,
      coalesce(sum(d.downloads), 0)::float8 as downloads, coalesce(sum(d.likes), 0)::float8 as likes,
      coalesce(sum(d.favorites), 0)::float8 as favorites
    from generate_series(${start}::timestamp, ${today}::timestamp, interval '1 day') s(day)
    left join chart_daily_stats d on d.day = s.day::date
    group by s.day order by s.day
  `;
}
function periodRanking(db: Db, days: number, sort: LeaderboardMetric, leaderboard = false): SQL {
  return sql`
    with published as materialized (${catalog(db)})
    select p.public_id::text as "publicId", p.title,
      sum(d.views)::float8 as views, sum(d.downloads)::float8 as downloads,
      sum(d.likes)::float8 as likes, sum(d.favorites)::float8 as favorites
      ${leaderboard ? sql`, sum(d.plays)::float8 as plays` : sql.empty()}
    from chart_daily_stats d join published p using (chart_id)
    where d.day between ${today} - ${days - 1}::int and ${today}
    group by p.public_id, p.title
    having sum(d.${metricColumn(sort)}) > 0
    order by ${metricColumn(sort)} desc, p.public_id limit ${leaderboard ? 25 : 15}
  `;
}
export async function publicLeaderboard(db: Db, days: number | "all", sort: LeaderboardMetric): Promise<LeaderboardRanking[]> {
  const metric = metricColumn(sort);
  const query = days === "all" ? sql`
    ${chartTotals(db, true)}
    select public_id::text as "publicId", title, views, downloads, likes, favorites, plays from chart_totals
    where ${metric} > 0 order by ${metric} desc, public_id limit 25
  ` : periodRanking(db, days, sort, true);
  return (await db.execute<LeaderboardRanking>(query)).rows;
}
export async function dashboardStats(db: Db, days: number, sort: StatMetric): Promise<DashStats> {
  return dashQueryRows<{ payload: DashStats }>(db, sql`
    with totals as (${totalsQuery(db)}), series as materialized (${trendSeries(days)}), ranking as (${periodRanking(db, days, sort)})
    select jsonb_build_object(
      'totals', (select to_jsonb(totals) from totals),
      'series', (select jsonb_agg(series order by day) from series),
      'period', (select jsonb_build_object('views', sum(views), 'downloads', sum(downloads),
        'likes', sum(likes), 'favorites', sum(favorites)) from series),
      'top', coalesce((select jsonb_agg(ranking) from ranking), '[]'::jsonb)
    ) as payload
  `).then(([row]) => row.payload);
}

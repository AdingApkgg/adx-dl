import { Button } from "@/client/components/ui/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkIcon, DownloadIcon, EyeIcon, HeartIcon } from "@/client/components/ui/icons";
import { type CSSProperties, useEffect } from "react";
import { Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { leaderboardMetrics, statMetrics, type ChartStats, type Engagement, type LeaderboardMetric, type StatsRanking } from "@/shared/community-stats";
import { getBrowserApi, getRenderApi } from "../lib/browser";
import { recordChartView } from "../lib/chart-activity";
import { loginHref } from "../lib/require-user";
import { chartStatsKey, statsApi } from "../queries/community-stats";
import { meQuery } from "../queries/me";
import { useDiscussionTask } from "./discussion-ui";
import { textLinkClass } from "./page-title";

const icons = { views: EyeIcon, downloads: DownloadIcon, likes: HeartIcon, favorites: BookmarkIcon };
export function metricName(metric: LeaderboardMetric) {
  return { views: m.stats_views, downloads: m.stats_downloads, likes: m.stats_likes, favorites: m.stats_favorites, plays: m.stats_plays }[metric]();
}
export function statNumber(value: number) { return new Intl.NumberFormat(getLocale()).format(value); }

export function ChartEngagement({ publicId }: { publicId: string }) {
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const client = useQueryClient(), location = useLocation(), task = useDiscussionTask();
  const queryKey = [...chartStatsKey(publicId), me?.id ?? null] as const;
  const stats = useQuery({
    queryKey, queryFn: () => statsApi(getBrowserApi()).chart(publicId),
    enabled: typeof window !== "undefined", staleTime: 60_000, retry: false,
  });
  useEffect(() => {
    function visible() { if (document.visibilityState !== "hidden") void recordChartView(publicId); }
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [publicId]);

  const currentStats = stats.data;
  if (!currentStats) return null;
  const active = me?.status === "active", { liked } = currentStats;
  async function toggle() {
    await task.run(async () => {
      const saved = await statsApi(getBrowserApi()).like(publicId, !liked);
      client.setQueryData<ChartStats>(queryKey, current => current ? { ...current, ...saved } : current);
    });
  }
  return <section aria-label={m.stats_chart_activity()} className="min-w-0 space-y-2">
    <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-base">
      {statMetrics.map(metric => {
        const Icon = icons[metric];
        return <div className="flex items-center gap-1.5" key={metric}>
          <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          <dt className="text-muted-foreground">{metricName(metric)}</dt>
          <dd className="font-medium tabular-nums">{statNumber(currentStats[metric])}</dd>
        </div>;
      })}
    </dl>
    {active ? <Button variant="outline" size="sm" type="button" aria-pressed={liked} disabled={task.pending} onClick={() => void toggle()}>
      <HeartIcon aria-hidden="true" className={liked ? "fill-current text-pink-600 dark:text-pink-400" : undefined} />{liked ? m.stats_unlike() : m.stats_like()}
    </Button> : me === null ? <Button asChild variant="outline" size="sm">
      <Link to={loginHref(location.pathname + location.search)}><HeartIcon aria-hidden="true" />{m.stats_like()}</Link>
    </Button> : null}
    {task.feedback}
  </section>;
}

export function StatTiles({ stats, charts }: { stats: Engagement; charts?: number }) {
  return <div className="community-stat-tiles"><dl className="community-stat-values">
    {charts !== undefined ? <div className="community-stat-tile">
      <dt className="text-base text-muted-foreground">{m.stats_public_charts()}</dt>
      <dd className="mt-1 text-base font-semibold tabular-nums">{statNumber(charts)}</dd>
    </div> : null}
    {statMetrics.map(metric => {
      const Icon = icons[metric];
      return <div key={metric} className="community-stat-tile">
        <dt className="flex flex-wrap items-center gap-1.5 text-base text-muted-foreground"><Icon aria-hidden="true" className="size-4" />{metricName(metric)}</dt>
        <dd className="mt-1 break-words text-base font-semibold tabular-nums">{statNumber(stats[metric])}</dd>
      </div>;
    })}
  </dl></div>;
}

export function StatsRankingTable({ items, rankedBy }: { items: StatsRanking[]; rankedBy?: LeaderboardMetric }) {
  if (!items.length) return <p className="community-empty">{m.stats_empty()}</p>;
  const Entries = rankedBy ? "ol" : "ul";
  const metrics = rankedBy ? leaderboardMetrics : statMetrics;
  const metricColumns = rankedBy ? `repeat(${metrics.length}, minmax(0, 1fr))` : undefined;
  return <div className="community-ranking" style={metricColumns ? { "--community-ranking-columns": `minmax(9rem, 2fr) ${metricColumns}` } as CSSProperties : undefined}>
    <div className="community-ranking-labels" aria-hidden="true">
      <span>{m.stats_chart()}</span>
      {metrics.map(metric => <span key={metric} className="[overflow-wrap:anywhere]">{metricName(metric)}</span>)}
    </div>
    <Entries role="list">
      {items.map((item, index) => <li className="community-ranking-row" key={item.publicId}>
        <div className="flex min-w-0 items-baseline gap-2.5">
          {rankedBy ? <span className="community-ranking-position shrink-0 text-base">
            <span className="sr-only">{m.leaderboard_rank()} </span>{index + 1}
          </span> : null}
          <Link className={`${textLinkClass} min-w-0 break-words text-base`} to={localizeHref(`/charts/${item.publicId}`)}>{item.title}</Link>
        </div>
        <dl className={metricColumns ? "@max-[28rem]:[--ranking-metric-columns:repeat(3,minmax(0,1fr))]" : undefined}
          style={metricColumns ? { gridTemplateColumns: `var(--ranking-metric-columns, ${metricColumns})` } : undefined}>
          {metrics.map(metric => <div key={metric} data-ranked={metric === rankedBy}>
            <dt>{metricName(metric)}</dt>
            <dd>{statNumber(item[metric] ?? 0)}</dd>
          </div>)}
        </dl>
      </li>)}
    </Entries>
  </div>;
}

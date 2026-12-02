import { Button } from "@astrodx/ui/components/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkIcon, DownloadIcon, EyeIcon, HeartIcon } from "lucide-react";
import { useEffect } from "react";
import { Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { statMetrics, type ChartStats, type Engagement, type StatMetric, type StatsRanking } from "@/shared/community-stats";
import { getBrowserApi, getRenderApi } from "../lib/browser";
import { recordChartView } from "../lib/chart-activity";
import { loginHref } from "../lib/require-user";
import { chartStatsKey, statsApi } from "../queries/community-stats";
import { meQuery } from "../queries/me";
import { useDiscussionTask } from "./discussion-ui";
import { textLinkClass } from "./page-title";

const icons = { views: EyeIcon, downloads: DownloadIcon, likes: HeartIcon, favorites: BookmarkIcon };
export function metricName(metric: StatMetric) {
  return { views: m.stats_views, downloads: m.stats_downloads, likes: m.stats_likes, favorites: m.stats_favorites }[metric]();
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
    <dl className="flex flex-wrap items-center gap-2.5 text-sm">
      {statMetrics.map(metric => {
        const Icon = icons[metric];
        return <div className="flex items-center gap-1.5 rounded-md border px-2.5 py-1" key={metric}>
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
  return <dl className="community-stat-tiles">
    {charts !== undefined ? <div className="community-stat-tile community-stat-total">
      <dt className="text-sm text-muted-foreground">{m.stats_public_charts()}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{statNumber(charts)}</dd>
    </div> : null}
    {statMetrics.map(metric => {
      const Icon = icons[metric];
      return <div key={metric} className="community-stat-tile">
        <dt className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"><Icon aria-hidden="true" className="size-4" />{metricName(metric)}</dt>
        <dd className="mt-1 break-words text-2xl font-semibold tabular-nums">{statNumber(stats[metric])}</dd>
      </div>;
    })}
  </dl>;
}

export function StatsRankingTable({ items, rankedBy }: { items: StatsRanking[]; rankedBy?: StatMetric }) {
  if (!items.length) return <p className="community-empty">{m.stats_empty()}</p>;
  return <div className="community-ranking">
    <ol className="community-ranking-compact list-none p-0">
      {items.map((item, index) => <li key={item.publicId}>
        <div className="flex min-w-0 items-center gap-2.5">
          {rankedBy ? <span className="community-ranking-position">
            <span className="sr-only">{m.leaderboard_rank()} </span>{index + 1}
          </span> : null}
          <Link className={`${textLinkClass} min-w-0 break-words text-sm`} to={localizeHref("/charts/" + item.publicId)}>{item.title}</Link>
        </div>
        <dl>
          {statMetrics.map(metric => <div key={metric} data-ranked={metric === rankedBy}>
            <dt>{metricName(metric)}</dt>
            <dd>{statNumber(item[metric])}</dd>
          </div>)}
        </dl>
      </li>)}
    </ol>
    <div className="community-ranking-wide overflow-x-auto">
    <table className="w-full text-sm">
      <thead className="bg-muted/60"><tr>
        {rankedBy ? <th scope="col" className="px-3 py-2.5 text-center font-medium">{m.leaderboard_rank()}</th> : null}
        <th scope="col" className="px-3 py-2.5 text-start font-medium">{m.stats_chart()}</th>
        {statMetrics.map(metric => <th key={metric} scope="col" aria-sort={metric === rankedBy ? "descending" : undefined}
          className="px-3 py-2.5 text-end font-medium">{metricName(metric)}</th>)}</tr></thead>
      <tbody>{items.map((item, index) => <tr key={item.publicId} className="border-t">
        {rankedBy ? <td className="px-3 py-2.5 text-center tabular-nums">
          <span className={index < 3 ? "inline-flex size-7 items-center justify-center rounded-full bg-primary/15 font-semibold text-primary" : "text-muted-foreground"}>
            {index + 1}
          </span>
        </td> : null}
        <th scope="row" className="max-w-64 break-words px-3 py-2.5 text-start font-medium"><Link className={textLinkClass} to={localizeHref("/charts/" + item.publicId)}>{item.title}</Link></th>
        {statMetrics.map(metric => <td className={"px-3 py-2.5 text-end tabular-nums" + (metric === rankedBy ? " font-semibold" : "")}
          key={metric}>{statNumber(item[metric])}</td>)}
      </tr>)}</tbody>
    </table>
    </div>
  </div>;
}

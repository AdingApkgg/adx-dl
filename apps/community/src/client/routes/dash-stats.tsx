import { Button } from "@astrodx/ui/components/button";
import { Form, useSearchParams } from "react-router";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { statMetrics, statsFilters, type StatMetric } from "@/shared/community-stats";
import { metricName, statNumber, StatTiles, StatsRankingTable } from "../components/community-stats";
import { DashError, DashViewHeading } from "../components/dash-ui";
import { loadDash } from "../lib/dash";
import type { Route } from "./+types/dash-stats";

export { headers, shouldRevalidate } from "../lib/dash";
const colors = { views: "var(--chart-1)", downloads: "var(--chart-2)", likes: "var(--chart-3)", favorites: "var(--chart-4)" };
const dashes = { views: "", downloads: "7 4", likes: "2 3", favorites: "8 3 2 3" };
function dayLabel(value: string) { return value.slice(5); }
export function loader({ context, url }: Route.LoaderArgs) {
  const filters = statsFilters.safeParse(Object.fromEntries(url.searchParams));
  return loadDash(context, url, api => api.statistics(filters.success ? filters.data : {}));
}
export default function DashStatsPage({ loaderData: dashboard }: Route.ComponentProps) {
  const [params] = useSearchParams();
  return <section className="min-w-0 space-y-5">
    <DashViewHeading title={m.stats_title()} description={m.stats_dash_hint()} />
    <Form key={params.toString()} method="get" action={localizeHref("/dash/stats")} className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm">{m.stats_period()}
        <select name="days" defaultValue={params.get("days") ?? "30"} className="min-h-11 rounded-md border bg-background px-3">
          {["7", "30", "90"].map(days => <option key={days} value={days}>{m.stats_days({ count: days })}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">{m.stats_rank_by()}
        <select name="sort" defaultValue={params.get("sort") ?? "downloads"} className="min-h-11 rounded-md border bg-background px-3">
          {statMetrics.map(metric => <option key={metric} value={metric}>{metricName(metric)}</option>)}
        </select>
      </label>
      <Button>{m.discussion_apply()}</Button>
    </Form>
    <StatTiles stats={dashboard.period} />
    <section className="community-panel min-w-0 space-y-3">
      <h2 className="font-semibold">{m.stats_daily()}</h2>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {statMetrics.map(metric => <span className="inline-flex items-center gap-2" key={metric}>
          <span className="inline-block h-2.5 w-2.5 rounded-full" aria-hidden="true" style={{ backgroundColor: colors[metric] }} />{metricName(metric)}
        </span>)}
      </div>
      <div className="h-72 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={dashboard.series} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="day" tickFormatter={dayLabel} minTickGap={20} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
            <YAxis allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
            <Tooltip contentStyle={{ background: "var(--popover)", borderColor: "var(--border)", color: "var(--popover-foreground)" }}
              formatter={(value, name) => [typeof value === "number" ? statNumber(value) : String(value), metricName(name as StatMetric)]} />
            {statMetrics.map(metric => <Line key={metric} type="monotone" dataKey={metric} stroke={colors[metric]}
              strokeDasharray={dashes[metric]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="text-sm text-muted-foreground">{m.stats_trend_hint()}</p>
      <details>
        <summary className="cursor-pointer text-sm">{m.stats_daily_table()}</summary>
        <div className="mt-2 max-h-80 overflow-auto rounded-lg border">
          <table className="w-full min-w-[26rem] text-sm">
            <thead className="sticky top-0 bg-muted"><tr><th scope="col" className="p-2 text-start">{m.stats_date()}</th>
              {statMetrics.map(metric => <th scope="col" className="p-2 text-end" key={metric}>{metricName(metric)}</th>)}</tr></thead>
            <tbody>{[...dashboard.series].reverse().map(day => <tr key={day.day} className="border-t">
              <th scope="row" className="p-2 text-start font-medium">{day.day}</th>
              {statMetrics.map(metric => <td className="p-2 text-end tabular-nums" key={metric}>{statNumber(day[metric])}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
    <section className="space-y-3">
      <h2 className="font-semibold">{m.stats_period_ranking()}</h2>
      <StatsRankingTable items={dashboard.top} />
    </section>
    <section className="space-y-3">
      <h2 className="font-semibold">{m.stats_public_totals()}</h2>
      <StatTiles stats={dashboard.totals} charts={dashboard.totals.charts} />
      <p className="text-sm text-muted-foreground">{m.stats_scope_hint()}</p>
    </section>
  </section>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

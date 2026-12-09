import { Select } from "@/client/components/ui/form-controls";
import { Button } from "@/client/components/ui/button";
import { Table } from "@cloudflare/kumo";
import { useSearchParams } from "react-router";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { statMetrics, statsFilters, type StatMetric } from "@/shared/community-stats";
import { metricName, statNumber, StatTiles, StatsRankingTable } from "../components/community-stats";
import { DashError, DashFilter, DashFilterField, DashSection, DashViewHeading } from "../components/dash-ui";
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
  const axisNumber = new Intl.NumberFormat(getLocale(), { notation: "compact", maximumFractionDigits: 1 });
  return <section className="dash-view">
    <DashViewHeading title={m.stats_title()} description={m.stats_dash_hint()} />
    <DashFilter key={params.toString()} action={localizeHref("/dash/stats")} label={m.stats_title()}>
      <DashFilterField id="dash-stats-days" label={m.stats_period()}>
        <Select id="dash-stats-days" name="days" defaultValue={params.get("days") ?? "30"}>
          {["7", "30", "90"].map(days => <option key={days} value={days}>{m.stats_days({ count: days })}</option>)}
        </Select>
      </DashFilterField>
      <DashFilterField id="dash-stats-sort" label={m.stats_rank_by()}>
        <Select id="dash-stats-sort" name="sort" defaultValue={params.get("sort") ?? "downloads"}>
          {statMetrics.map(metric => <option key={metric} value={metric}>{metricName(metric)}</option>)}
        </Select>
      </DashFilterField>
      <div className="dash-filter-actions"><Button type="submit">{m.discussion_apply()}</Button></div>
    </DashFilter>
    <StatTiles stats={dashboard.period} />
    <DashSection title={m.stats_daily()}>
      <div className="dash-chart-legend">
        {statMetrics.map(metric => <span className="dash-chart-legend-item" key={metric}>
          <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
            <line x1="0" x2="18" y1="4" y2="4" stroke={colors[metric]} strokeWidth="2" strokeDasharray={dashes[metric]} />
          </svg>{metricName(metric)}
        </span>)}
      </div>
      <div className="dash-chart-frame">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={dashboard.series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="day" tickFormatter={dayLabel} minTickGap={20} tick={{ fill: "var(--muted-foreground)", fontSize: 14 }} />
            <YAxis width={48} allowDecimals={false} tickFormatter={(value: number) => axisNumber.format(value)}
              tick={{ fill: "var(--muted-foreground)", fontSize: 14 }} />
            <Tooltip contentStyle={{ background: "var(--popover)", borderColor: "var(--border)", color: "var(--popover-foreground)" }}
              formatter={(value, name) => [typeof value === "number" ? statNumber(value) : String(value), metricName(name as StatMetric)]} />
            {statMetrics.map(metric => <Line key={metric} type="monotone" dataKey={metric} stroke={colors[metric]}
              strokeDasharray={dashes[metric]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="text-base text-muted-foreground">{m.stats_trend_hint()}</p>
      <details className="dash-disclosure border-t">
        <summary>{m.stats_daily_table()}</summary>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: A scrollable data table must be reachable by keyboard. */}
        <div className="dash-data-scroll max-h-80" role="region" aria-label={m.stats_daily_table()} tabIndex={0}>
          <Table className="dash-data-table" aria-label={m.stats_daily_table()}>
            <Table.Header>
              <Table.Row>
                <Table.Head {...{ scope: "col" }}>{m.stats_date()}</Table.Head>
                {statMetrics.map(metric => <Table.Head key={metric} {...{ scope: "col" }} className="text-end">
                  {metricName(metric)}
                </Table.Head>)}
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {[...dashboard.series].reverse().map(day => <Table.Row key={day.day}>
                <th scope="row" className="p-3 font-medium">{day.day}</th>
                {statMetrics.map(metric => <Table.Cell className="text-end" key={metric}>{statNumber(day[metric])}</Table.Cell>)}
              </Table.Row>)}
            </Table.Body>
          </Table>
        </div>
      </details>
    </DashSection>
    <DashSection title={m.stats_period_ranking()}>
      <StatsRankingTable items={dashboard.top} />
    </DashSection>
    <DashSection title={m.stats_public_totals()}>
      <StatTiles stats={dashboard.totals} charts={dashboard.totals.charts} />
      <p className="text-base text-muted-foreground">{m.stats_scope_hint()}</p>
    </DashSection>
  </section>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

import { Select } from "@/client/components/ui/form-controls";
import { Button } from "@/client/components/ui/button";
import { data, Form, Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import { leaderboardApiFilters, leaderboardMetrics } from "@/shared/community-stats";
import { apiContext } from "@/shared/router-context";
import { metricName, StatsRankingTable } from "../components/community-stats";
import { ErrorCard } from "../components/error-card";
import { PageTitle } from "../components/page-title";
import { statsApi } from "../queries/community-stats";
import { publicHeaders } from "./public-charts";
import type { Route } from "./+types/leaderboard";

export const headers = () => publicHeaders;
export function meta() { return [{ title: `${m.leaderboard_title()} · ${m.site_name()}` }]; }

export async function loader({ context, url }: Route.LoaderArgs) {
  const filters = leaderboardApiFilters.safeParse(Object.fromEntries(url.searchParams));
  if (!filters.success) throw data(null, { status: 400, headers: publicHeaders });
  const days = filters.data.days ?? "7", sort = filters.data.sort ?? "downloads";
  try {
    const { items } = await statsApi(context.get(apiContext)).leaderboard({ days, sort });
    return data({ items, days, sort }, { headers: publicHeaders });
  } catch (error) {
    throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: publicHeaders });
  }
}

export default function Leaderboard({ loaderData: { items, days, sort } }: Route.ComponentProps) {
  return <main className="community-reading min-w-0 space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <PageTitle description={m.leaderboard_hint()}>{m.leaderboard_title()}</PageTitle>
      <Button asChild variant="outline"><Link to={localizeHref("/stats")}>{m.stats_title()}</Link></Button>
    </header>
    <Form key={`${days}/${sort}`} method="get" action={localizeHref("/leaderboard")} className="community-panel flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-base">{m.stats_period()}
        <Select name="days" defaultValue={days} className="min-h-11 rounded-md border bg-background px-3">
          {["7", "30", "90"].map(option => <option key={option} value={option}>{m.stats_days({ count: option })}</option>)}
          <option value="all">{m.leaderboard_all_time()}</option>
        </Select>
      </label>
      <label className="grid gap-1 text-base">{m.stats_rank_by()}
        <Select name="sort" defaultValue={sort} className="min-h-11 rounded-md border bg-background px-3">
          {leaderboardMetrics.map(metric => <option key={metric} value={metric}>{metricName(metric)}</option>)}
        </Select>
      </label>
      <Button>{m.discussion_apply()}</Button>
    </Form>
    <StatsRankingTable items={items} rankedBy={sort} />
    <p className="text-base text-muted-foreground">{days === "all" ? m.stats_scope_hint() : m.stats_trend_hint()}</p>
  </main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <ErrorCard error={error} />; }

import { Button } from "@/client/components/ui/button";
import { localizeHref } from "@/paraglide/runtime.js";
import { data, Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { apiContext } from "@/shared/router-context";
import { ApiError } from "@/shared/api-client";
import { StatTiles, StatsRankingTable } from "../components/community-stats";
import { ErrorCard } from "../components/error-card";
import { PageTitle } from "../components/page-title";
import { statsApi } from "../queries/community-stats";
import { publicHeaders } from "./public-charts";
import type { Route } from "./+types/community-stats";

export const headers = () => publicHeaders;
export function meta() { return [{ title: m.stats_title() + " · " + m.site_name() }]; }
export async function loader({ context }: Route.LoaderArgs) {
  try { return data(await statsApi(context.get(apiContext)).total(), { headers: publicHeaders }); }
  catch (error) {
    throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: publicHeaders });
  }
}
export default function CommunityStatsPage({ loaderData }: Route.ComponentProps) {
  return <main className="community-reading min-w-0 space-y-6">
    <PageTitle description={m.stats_public_hint()}>{m.stats_title()}</PageTitle>
    <StatTiles stats={loaderData} charts={loaderData.charts} />
    <section className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{m.stats_public_ranking()}</h2>
        <Button asChild variant="outline" size="sm"><Link to={localizeHref("/leaderboard")}>{m.leaderboard_title()}</Link></Button>
      </header>
      <StatsRankingTable items={loaderData.top} />
    </section>
    <p className="text-base text-muted-foreground">{m.stats_scope_hint()}</p>
  </main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <ErrorCard error={error} />; }

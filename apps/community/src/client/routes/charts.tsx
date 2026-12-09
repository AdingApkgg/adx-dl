import { LocalTime } from "../components/local-time";
import { Select } from "@/client/components/ui/form-controls";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { dehydrate, HydrationBoundary, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { apiContext, queryClientContext } from "@/shared/router-context";
import { PageTitle, textLinkClass } from "../components/page-title";
import { LoadingState } from "../components/ui-states";
import { DashFilterField } from "../components/dash-ui";
import { dashBytes } from "../lib/dash";
import { getRenderApi } from "../lib/browser";
import { chartErrorMessage } from "../lib/chart-errors";
import { accountErrorRedirect } from "../lib/account-errors";
import { requireUser } from "../lib/require-user";
import { chartsQuery } from "../queries/charts";
import type { Route } from "./+types/charts";
export async function loader({ context, url }: Route.LoaderArgs) {
  await requireUser(context, url);
  const client = context.get(queryClientContext);
  await client.query(chartsQuery(context.get(apiContext), undefined, { q: url.searchParams.get("q") ?? "", status: url.searchParams.get("status") ?? "all" }));
  return { dehydratedState: dehydrate(client) };
}
export function meta() { return [{ title: `${m.charts_title()} - ${m.site_name()}` }, { name: "robots", content: "noindex" }]; }
export default function Charts({ loaderData }: Route.ComponentProps) {
  return <HydrationBoundary state={loaderData.dehydratedState}><ChartList /></HydrationBoundary>;
}
function ChartList() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const filters = { q: params.get("q") ?? "", status: params.get("status") ?? "all" };
  const scope = JSON.stringify(filters);
  const [history, setHistory] = useState<{ scope: string; cursors: (string | undefined)[] }>({ scope, cursors: [undefined] });
  const cursors = history.scope === scope ? history.cursors : [undefined];
  const setCursors = (update: (string | undefined)[] | ((value: (string | undefined)[]) => (string | undefined)[])) => setHistory({ scope, cursors: typeof update === "function" ? update(cursors) : update });
  const { data, error, isFetching, isPending } = useQuery(chartsQuery(getRenderApi(), cursors.at(-1), filters));
  useEffect(() => {
    if (!error) return;
    const target = accountErrorRedirect(error, `${location.pathname}${location.search}`);
    if (target) window.location.assign(target);
  }, [error, location.pathname, location.search]);
  return <main className="community-author-workspace space-y-6">
    <header className="community-page-heading">
      <PageTitle description={m.charts_private_hint()}>{m.charts_title()}</PageTitle>
      <Button asChild><Link to={localizeHref("/me/charts/new")}>{m.chart_new()}</Link></Button>
    </header>
    <form role="search" aria-label={m.public_charts_search()} className="dash-filter" onSubmit={event => {
      event.preventDefault(); const values = new FormData(event.currentTarget);
      setCursors([undefined]); setParams({ q: String(values.get("q") ?? ""), status: String(values.get("status") ?? "all") });
    }}>
      <DashFilterField id="private-charts-query" label={m.public_charts_search()} search>
        <input id="private-charts-query" key={filters.q} name="q" type="search" defaultValue={filters.q} maxLength={240} className="rounded border bg-background p-2" />
      </DashFilterField>
      <DashFilterField id="private-charts-status" label={m.chart_metadata_status()}>
        <Select id="private-charts-status" key={filters.status} name="status" defaultValue={filters.status}>
          <option value="all">{m.chart_metadata_all()}</option><option value="draft">{m.chart_publication_status_private()}</option><option value="published">{m.chart_publication_status_public()}</option>
        </Select>
      </DashFilterField>
      <div className="dash-filter-actions"><Button type="submit">{m.public_charts_search()}</Button></div>
    </form>
    {error ? <Alert variant="destructive">{chartErrorMessage(error)}</Alert> : null}
    {isPending ? <LoadingState label={m.ui_route_loading()} /> : null}
    {data ? <>
      <div className="space-y-1 text-base text-muted-foreground">
        <p>{m.chart_usage({ used: dashBytes(data.usage.usedBytes), quota: dashBytes(data.usage.quotaBytes) })}</p>
        {data.usage.reservedBytes ? <p>{m.chart_usage_reserved({ reserved: (data.usage.reservedBytes / (1024 * 1024)).toFixed(2) })}</p> : null}
      </div>
      {!data.items.length ? <p>{m.charts_empty()}</p> : <ul className="dash-record-list">{data.items.map((chart) => <li key={chart.id} className="dash-record">
        <Link to={localizeHref(`/me/charts/${chart.id}`)} className={`${textLinkClass} dash-record-title`}>{chart.title}</Link>
        <p className="text-base text-muted-foreground break-words">{chart.artist}</p>
        <p className="text-base">{m.chart_difficulties()}: {chart.summary.difficulties.map((row) => `${row.difficulty} (${row.level ?? "—"})`).join(" · ")}</p>
        <LocalTime className="text-base text-muted-foreground" value={chart.updatedAt} dateOnly />
      </li>)}</ul>}
      <div className="dash-pagination">
        {cursors.length > 1 ? <Button variant="outline" disabled={isFetching} onClick={() => setCursors((rows) => rows.slice(0, -1))}>{m.chart_previous()}</Button> : null}
        {data.nextCursor ? <Button variant="outline" disabled={isFetching} onClick={() => setCursors((rows) => [...rows, data.nextCursor!])}>{m.chart_next()}</Button> : null}
      </div>
    </> : null}
  </main>;
}

import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { AuthorNavigation } from "../components/author-navigation";
import { LoadingState } from "../components/ui-states";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { dehydrate, HydrationBoundary, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { data, Link, useLocation, useNavigate } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import type { ChartDto } from "@/shared/charts";
import { apiContext, queryClientContext } from "@/shared/router-context";
import { ChartPublication } from "../components/chart-publication";
import { ChartSummary } from "../components/chart-summary";
import { PageTitle, textLinkClass } from "../components/page-title";
import { PrivateChartPreview } from "../components/private-chart-preview";
import { accountErrorRedirect } from "../lib/account-errors";
import { getBrowserApi, getRenderApi } from "../lib/browser";
import { chartErrorMessage } from "../lib/chart-errors";
import { requireUser } from "../lib/require-user";
import { authorChartQuery, chartsApi } from "../queries/charts";
import { useImports } from "../imports/provider";
import { meQuery } from "../queries/me";
import type { Route } from "./+types/chart-detail";
export async function loader({ context, url, params }: Route.LoaderArgs) {
  const actor = (await requireUser(context, url)).id;
  const client = context.get(queryClientContext);
  try { await client.query(authorChartQuery(context.get(apiContext), actor, params.id)); }
  catch (error) { if (error instanceof ApiError && error.status === 404) throw data(null, { status: 404 }); throw error; }
  return { actor, dehydratedState: dehydrate(client) };
}
export function meta() { return [{ title: `${m.chart_detail()} - ${m.site_name()}` }, { name: "robots", content: "noindex" }]; }
export default function ChartDetail({ loaderData, params }: Route.ComponentProps) {
  return <HydrationBoundary state={loaderData.dehydratedState}><OwnerDetail key={`${loaderData.actor}/${params.id}`} actor={loaderData.actor} id={params.id} /></HydrationBoundary>;
}
function OwnerDetail({ actor, id }: { actor: string; id: string }) {
  const client = useQueryClient(), imports = useImports();
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const allowed = me?.id === actor && me.status === "active" && (!imports || imports.actor === actor);
  const [denied, setDenied] = useState<ApiError | null>(null);
  const query = useQuery({ ...authorChartQuery(getRenderApi(), actor, id), enabled: allowed && !denied });
  const denial = query.error instanceof ApiError && [401, 403, 404].includes(query.error.status) ? query.error : denied;
  const lease = useRef(false);
  lease.current = allowed && !denial;
  useEffect(() => {
    if (denial) setDenied(denial);
    if (!allowed || denial) client.removeQueries({ queryKey: authorChartQuery(getRenderApi(), actor, id).queryKey, exact: true });
  }, [allowed, denial, actor, id, client]);
  useEffect(() => () => { lease.current = false; }, []);
  if (!allowed) return null;
  if (denial) return <Alert role="alert" variant="destructive">{chartErrorMessage(denial)}</Alert>;
  if (!query.data) return query.error ? <Alert role="alert" variant="destructive">{chartErrorMessage(query.error)}</Alert> : <LoadingState label={m.ui_route_loading()} />;
  return <Detail actor={actor} id={id} chart={query.data} queryError={query.error} isOwner={() => lease.current} />;
}
function Detail({ actor, id, chart, queryError, isOwner }: { actor: string; id: string; chart: ChartDto; queryError: unknown; isOwner: () => boolean }) {
  const client = useQueryClient(); const navigate = useNavigate(); const location = useLocation();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const isCurrent = () => alive.current && isOwner();
  const [pending, setPending] = useState(false); const [error, setError] = useState<unknown>();
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!queryError) return;
    const target = accountErrorRedirect(queryError, `${location.pathname}${location.search}`);
    if (target) window.location.assign(target);
  }, [queryError, location.pathname, location.search]);
  const refresh = async (updated?: ChartDto) => {
    if (!isCurrent()) return;
    if (updated) client.setQueryData(authorChartQuery(getBrowserApi(), actor, id).queryKey, updated);
    await Promise.all([client.invalidateQueries({ queryKey: authorChartQuery(getBrowserApi(), actor, id).queryKey, exact: true }), client.invalidateQueries({ queryKey: ["me", "charts"] })]);
  };
  const fail = (failure: unknown) => {
    if (!isCurrent()) return;
    const target = accountErrorRedirect(failure, `${location.pathname}${location.search}`);
    if (target) window.location.assign(target); else setError(failure);
  };
  const current = chart.versions.find((version) => version.id === chart.currentVersionId);
  async function remove() {
    setPending(true); setError(undefined);
    try {
      await chartsApi(getBrowserApi()).remove(id, chart.revision);
      if (!isCurrent()) return;
      client.removeQueries({ queryKey: authorChartQuery(getBrowserApi(), actor, id).queryKey, exact: true });
      client.removeQueries({ queryKey: ["me", "charts"] });
      await navigate(localizeHref("/me/charts"));
    } catch (failure) { await refresh(); fail(failure); }
    finally { if (isCurrent()) setPending(false); }
  }
  return <main className="community-author-page space-y-6">
    <AuthorNavigation id={id} view="edit" />
    <PageTitle>{chart.title}</PageTitle>
    <nav className="community-toolbar">
      <Button asChild><Link to={localizeHref(`/me/charts/new?chart=${encodeURIComponent(id)}`)}>{m.local_chart_draft_replace()}</Link></Button>
      <Link to={localizeHref("/me/charts")} className={textLinkClass}>{m.charts_title()}</Link>
    </nav>
    {current ? <><ChartSummary summary={current.summary} /><PrivateChartPreview key={current.id} id={id} versionId={current.id} summary={current.summary} /></> : null}
    <ChartPublication chart={chart} busy={pending} setBusy={setPending} refresh={refresh} isCurrent={isCurrent} />
    <section className="community-danger-panel space-y-3" aria-label={m.ui_author_danger()}><h2 className="community-section-title">{m.ui_author_danger()}</h2><p className="text-base leading-7 text-muted-foreground">{m.chart_delete_hint()}</p><Button type="button" variant="destructive" disabled={pending} onClick={() => setDeleting(true)}>{m.chart_delete()}</Button></section>
    <ConfirmationDialog open={deleting} onOpenChange={setDeleting} title={m.chart_delete_confirm()} description={m.chart_delete_hint()} confirmLabel={m.chart_delete()} cancelLabel={m.dash_cancel()} pending={pending} onConfirm={() => void remove()}>
      {error || queryError ? <Alert role="alert" variant="destructive">{chartErrorMessage(error ?? queryError)}</Alert> : null}
    </ConfirmationDialog>
    {!deleting && (error || queryError) ? <Alert role="alert" variant="destructive">{chartErrorMessage(error ?? queryError)}</Alert> : null}
  </main>;
}

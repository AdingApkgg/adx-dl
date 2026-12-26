import { Alert } from "@/client/components/ui/alert";
import { dehydrate, HydrationBoundary, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { queryClientContext } from "@/shared/router-context";
import { newLocalDraft } from "../author/local-draft";
import { LocalDraftEditor } from "../components/local-draft-editor";
import { ArrowLeftIcon } from "../components/ui/icons";
import { PageTitle } from "../components/page-title";
import { LoadingState } from "../components/ui-states";
import { getRenderApi } from "../lib/browser";
import { chartErrorMessage } from "../lib/chart-errors";
import { requireUser } from "../lib/require-user";
import { useHydrated } from "../lib/use-hydrated";
import { authorChartQuery } from "../queries/charts";
import { localDraftQuery } from "../queries/local-drafts";
import { meQuery } from "../queries/me";
import type { Route } from "./+types/chart-new";

export async function loader({ context, url }: Route.LoaderArgs) {
  const me = await requireUser(context, url);
  return { actor: me.id, dehydratedState: dehydrate(context.get(queryClientContext)) };
}
export function meta() { return [{ title: `${m.chart_new()} - ${m.site_name()}` }, { name: "robots", content: "noindex" }]; }
export default function ChartNew({ loaderData }: Route.ComponentProps) {
  return <HydrationBoundary state={loaderData.dehydratedState}><NewChart actor={loaderData.actor} /></HydrationBoundary>;
}
function NewChart({ actor }: { actor: string }) {
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const hydrated = useHydrated();
  const [params] = useSearchParams();
  const id = params.get("draft"), requestedChart = params.get("chart");
  const allowed = me?.id === actor && me.status === "active";
  const draft = useQuery({ ...localDraftQuery(actor, id ?? ""), enabled: Boolean(allowed && hydrated && id) });
  const chartId = id ? draft.data?.target?.chartId : requestedChart;
  const chart = useQuery({ ...authorChartQuery(getRenderApi(), actor, chartId ?? ""), enabled: Boolean(allowed && hydrated && chartId) });
  // Keep the editor mounted (including undo history) when its first save adds ?draft=.
  const studio = !id && params.get("studio") === "1";
  const draftId = useMemo(() => id ?? (hydrated ? newLocalDraft().id : ""), [id, hydrated, requestedChart, studio]);
  if (!allowed) return me === undefined ? <LoadingState label={m.ui_route_loading()} /> : null;
  const loading = !hydrated || id && draft.isPending || chartId && chart.isPending;
  const title = chartId ? m.local_chart_draft_replace() : m.chart_new();
  return <main className="community-author-page community-draft-page">
    <header className="community-draft-page-header">
      <Link to={localizeHref("/me/workbench")} className="community-inline-action justify-start">
        <ArrowLeftIcon aria-hidden="true" className="size-4" />{m.author_workbench()}
      </Link>
      <PageTitle description={m.ui_author_draft_intro()}>{title}</PageTitle>
    </header>
    {loading ? <LoadingState label={m.ui_route_loading()} /> : null}
    {!loading && id && !draft.data ? <Alert role="alert" variant="destructive">
      {draft.error ? m.local_chart_draft_storage_error() : m.local_chart_draft_missing()}{" "}
      <Link to={localizeHref("/me/charts/new")} className="community-inline-action">{m.chart_new()}</Link>
    </Alert> : null}
    {!loading && chart.error ? <Alert role="alert" variant="destructive">{chartErrorMessage(chart.error)}</Alert> : null}
    {!loading && (draft.data || !id && (!chartId || chart.data)) ? <LocalDraftEditor key={`${actor}/${draftId}`} ownerId={actor} startStudio={studio}
      initial={draft.data ?? { ...newLocalDraft(chart.data), id: draftId }} chart={chart.data} /> : null}

  </main>;
}

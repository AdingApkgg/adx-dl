import { Select, Checkbox } from "@/client/components/ui/form-controls";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Textarea } from "@/client/components/ui/textarea";
import { toast } from "@/client/components/ui/sonner";
import { type FormEvent, useState } from "react";
import { Link, useLocation, useRevalidator, useSearchParams } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import type { DashChart } from "@/shared/dash";
import { DASH_CHART_SEARCH_LIMIT, type DashChartFilters, dashChartStatuses } from "@/shared/dash-charts";
import { DashEmpty, DashError, DashFilter, DashFilterField, DashPager, DashTag, DashViewHeading } from "../components/dash-ui";
import { textLinkClass } from "../components/page-title";
import { accountErrorRedirect } from "../lib/account-errors";
import { errorCodeOf } from "../lib/auth-errors";
import { getBrowserApi } from "../lib/browser";
import { loadDash } from "../lib/dash";
import { useViewerDateFormatter } from "../lib/local-time";
import { loginHref } from "../lib/require-user";
import { dashApi } from "../queries/dash";
import type { Route } from "./+types/dash-charts";
export { headers, shouldRevalidate } from "../lib/dash";
function chartFilters(params: URLSearchParams): DashChartFilters {
  const q = params.get("q")?.trim().slice(0, DASH_CHART_SEARCH_LIMIT) || undefined;
  const status = dashChartStatuses.find(value => value === params.get("status"));
  return { q, status };
}
export async function loader({ context, url }: Route.LoaderArgs) {
  const cursor = url.searchParams.get("cursor") || undefined;
  return loadDash(context, url, api => api.charts({ ...chartFilters(url.searchParams), cursor }));
}
export default function DashCharts({ loaderData: page }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const { q, status } = chartFilters(params);
  const hasFilters = Boolean(q || status);
  const base = localizeHref("/dash/charts");

  return <section className="dash-view" aria-labelledby="dash-charts-heading">
    <DashViewHeading title={m.dash_charts()} description={m.dash_charts_hint()} count={page.items.length} id="dash-charts-heading" />
    <DashFilter key={params.toString()} action={base} label={m.public_charts_search()}>
      <DashFilterField id="dash-charts-q" label={m.public_charts_search()} search>
        <Input type="search" id="dash-charts-q" name="q" defaultValue={q} maxLength={DASH_CHART_SEARCH_LIMIT}
          placeholder={m.dash_chart_search_hint()} className="min-h-11" />
      </DashFilterField>
      <DashFilterField id="dash-charts-status" label={m.dash_chart_filter_status()}>
        <Select id="dash-charts-status" name="status" defaultValue={status ?? ""}>
          <option value="">{m.dash_chart_all_statuses()}</option>
          <option value="public">{m.dash_chart_public()}</option>
          <option value="moderated">{m.dash_chart_moderated()}</option>
        </Select>
      </DashFilterField>
      <div className="dash-filter-actions">
        <Button type="submit" className="min-h-11">{m.library_search()}</Button>
        {hasFilters ? <Button asChild variant="outline" className="min-h-11">
          <Link to={base}>{m.ui_clear_filters()}</Link>
        </Button> : null}
      </div>
    </DashFilter>
    {page.items.length ? <ul className="dash-record-list">{page.items.map(chart => <li key={`${chart.id}/${chart.revision}`}><ChartRow chart={chart} /></li>)}</ul> :
      <DashEmpty>{hasFilters ? m.dash_chart_no_results() : m.dash_empty()}</DashEmpty>}
    <DashPager base="/dash/charts" nextCursor={page.nextCursor} />
  </section>;
}
export function ChartRow({ chart, instanceId }: { chart: DashChart; instanceId?: string }) {
  const formatDate = useViewerDateFormatter();
  const fieldId = instanceId ?? chart.publicId;
  const [open, setOpen] = useState(false), [reason, setReason] = useState(""), [confirmed, setConfirmed] = useState(false), [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null), [reauth, setReauth] = useState(false);
  const location = useLocation(), revalidator = useRevalidator();
  const here = `${location.pathname}${location.search}`;
  const count = Array.from(reason.trim()).length;
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!confirmed || count < 1 || count > 500 || pending) return;
    setPending(true); setFailure(null); setReauth(false);
    try {
      const saved = await dashApi(getBrowserApi()).moderate(chart.id, { reason: reason.trim(), expectedRevision: chart.revision });
      if (saved.status !== "moderated" || saved.pending !== false) { setFailure(m.dash_unconfirmed()); void revalidator.revalidate(); return; }
      toast.success(m.dash_taken_down()); setOpen(false);
      await revalidator.revalidate();
    } catch (error) {
      const target = accountErrorRedirect(error, here);
      if (target) { window.location.assign(target); return; }
      const code = errorCodeOf(error);
      if (code === "REAUTH_REQUIRED" || code === "SESSION_NOT_FRESH") { setReauth(true); setFailure(m.dash_reauth()); }
      else if (error instanceof ApiError && error.status === 409) { setFailure(m.dash_conflict()); }
      else if (error instanceof ApiError && error.status === 403) { setFailure(m.dash_denied_body()); }
      else { setFailure(m.dash_unconfirmed()); }
      // A failed response may follow a committed takedown. Re-read instead of claiming success.
      void revalidator.revalidate();
    } finally { setPending(false); }
  }
  return <article className="dash-record">
    <div className="dash-record-header"><div className="space-y-1">
      <h3 className="dash-record-title">{chart.status === "public" ? <Link to={localizeHref(`/charts/${chart.publicId}`)} className={textLinkClass}>{chart.title}</Link> : chart.title} <span className="text-muted-foreground">#{chart.publicId}</span></h3>
      {chart.artist ? <p className="dash-record-meta">{chart.artist}</p> : null}
      <p className="text-base">{chart.author ? <Link to={localizeHref(`/u/${chart.author.publicId}`)} className={textLinkClass}>{chart.author.name} · #{chart.author.publicId}</Link> : m.public_chart_anonymous()}</p>
    </div><DashTag tone={chart.pending ? "warning" : chart.status === "moderated" ? "danger" : "success"}>
      {chart.pending ? m.dash_pending() : chart.status === "moderated" ? m.dash_chart_moderated() : m.dash_chart_public()}
    </DashTag></div>
    <p className="dash-record-meta">{m.dash_published_at({ date: formatDate(chart.publishedAt) })}</p>
    {chart.moderation ? <div className="dash-note space-y-1 text-base">
      <p className="whitespace-pre-wrap break-words">{chart.moderation.reason}</p>
      <p className="text-base text-muted-foreground">{m.dash_moderated_by({ id: chart.moderation.actorPublicId, date: formatDate(chart.moderation.createdAt) })}</p>
    </div> : null}
    {chart.status === "public" && !open ? <div className="dash-inline-actions"><Button variant="outline" onClick={() => setOpen(true)}>{m.dash_take_down()}</Button></div> : null}
    {open && chart.status === "public" ? <form onSubmit={submit} className="dash-moderation space-y-3 border border-destructive/30 p-4">
      <p className="text-base">{m.dash_take_down_hint()}</p>
      <label className="grid gap-2 text-base font-medium" htmlFor={`moderation-${fieldId}`}>{m.dash_reason()}
        <Textarea id={`moderation-${fieldId}`} name="reason" value={reason} onChange={event => setReason(event.target.value)} maxLength={1000} rows={3} required disabled={pending} aria-describedby={`reason-count-${fieldId}`} />
      </label>
      <p id={`reason-count-${fieldId}`} className="text-base text-muted-foreground">{count}/500</p>
      <label className="flex items-start gap-2 text-base"><Checkbox checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={pending} className="mt-1 accent-destructive" />{m.dash_confirm_take_down({ id: chart.publicId })}</label>
      <div className="dash-inline-actions"><Button type="submit" variant="destructive" disabled={pending || !confirmed || count < 1 || count > 500}>{pending ? m.dash_submitting() : m.dash_confirm()}</Button><Button type="button" variant="outline" disabled={pending} onClick={() => { setOpen(false); setReason(""); setConfirmed(false); setFailure(null); }}>{m.dash_cancel()}</Button></div>
    </form> : null}
    {failure ? <Alert variant="destructive"><p>{failure} {reauth ? <a href={loginHref(here, { reauth: "1" })} className={textLinkClass}>{m.settings_reauth()}</a> : null}</p></Alert> : null}
  </article>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

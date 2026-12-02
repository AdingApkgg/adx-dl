import { Button } from "@astrodx/ui/components/button";
import { Input } from "@astrodx/ui/components/input";
import { type FormEvent, useState } from "react";
import { Form, Link, useRevalidator, useSearchParams } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { CHART_GIB, DEFAULT_CHART_QUOTA_BYTES } from "@/shared/charts";
import type { DashUser } from "@/shared/dash";
import {
  DASH_USER_NEAR_QUOTA_PERCENT, DASH_USER_SEARCH_LIMIT,
  type DashUserQuotaFilter, dashUserQuotaFilters, dashUserStatuses,
} from "@/shared/dash-users";
import { Avatar } from "../components/avatar";
import { DashError, DashPager, DashViewHeading, DashEmpty } from "../components/dash-ui";
import { textLinkClass } from "../components/page-title";
import { dashBytes, dashDate, loadDash } from "../lib/dash";
import { getBrowserApi } from "../lib/browser";
import { dashApi } from "../queries/dash";
import type { Route } from "./+types/dash-users";
export { headers, shouldRevalidate } from "../lib/dash";

function userFilters(params: URLSearchParams) {
  return {
    q: params.get("q")?.replaceAll("\0", "").trim().slice(0, DASH_USER_SEARCH_LIMIT) || undefined,
    status: dashUserStatuses.find(value => value === params.get("status")),
    quota: dashUserQuotaFilters.find(value => value === params.get("quota")),
  };
}

export async function loader({ context, url }: Route.LoaderArgs) {
  const params = url.searchParams;
  return loadDash(context, url, api => api.users({ ...userFilters(params), cursor: params.get("cursor") || undefined }));
}

function accountLabel(status: DashUser["status"]) {
  return status === "active" ? m.dash_account_active() : m.dash_account_pending();
}

function quotaLabel(quota: DashUserQuotaFilter) {
  return {
    default: m.dash_users_quota_default,
    custom: m.dash_users_quota_custom,
    near_limit: m.dash_users_quota_near,
    at_limit: m.dash_users_quota_limit,
  }[quota]();
}

export default function DashUsers({ loaderData: page }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const revalidator = useRevalidator();
  const [notice, setNotice] = useState("");
  const filters = userFilters(params);
  const filtered = Boolean(filters.q || filters.status || filters.quota);
  const base = localizeHref("/dash/users");

  async function onSaved(user: DashUser) {
    setNotice(m.dash_users_quota_updated({ publicId: user.publicId }));
    await revalidator.revalidate();
  }

  return <section className="space-y-4" aria-labelledby="dash-users-heading">
    <DashViewHeading title={m.dash_users()} description={m.dash_users_hint()} count={page.items.length} id="dash-users-heading" />
    <Form key={JSON.stringify(filters)} action={base} method="get" role="search" aria-label={m.dash_users_search()}
      className="community-filter grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
      <label className="grid min-w-0 gap-2 text-sm font-medium">
        {m.dash_users_search()}
        <Input type="search" name="q" defaultValue={filters.q} maxLength={DASH_USER_SEARCH_LIMIT}
          placeholder={m.dash_users_search_hint()} className="min-h-11" />
      </label>
      <label className="grid gap-2 text-sm font-medium">
        {m.dash_users_status()}
        <select name="status" defaultValue={filters.status ?? ""} className="min-h-11 rounded-md border bg-background px-3">
          <option value="">{m.dash_users_all_statuses()}</option>
          {dashUserStatuses.map(status => <option key={status} value={status}>{accountLabel(status)}</option>)}
        </select>
      </label>
      <label className="grid gap-2 text-sm font-medium">
        {m.dash_users_quota_filter()}
        <select name="quota" defaultValue={filters.quota ?? ""} className="min-h-11 rounded-md border bg-background px-3">
          <option value="">{m.dash_users_all_quotas()}</option>
          {dashUserQuotaFilters.map(quota => <option key={quota} value={quota}>{quotaLabel(quota)}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11">{m.dash_users_apply()}</Button>
        {filtered ? <Button asChild variant="outline" className="min-h-11">
          <Link to={base}>{m.ui_clear_filters()}</Link>
        </Button> : null}
      </div>
    </Form>
    <p className="sr-only" role="status">{notice}</p>
    {page.items.length ? <ul className="grid list-none gap-3 p-0 lg:grid-cols-2">
      {page.items.map(user => <li key={user.publicId} className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar id={user.publicId} name={user.name} image={user.image} size={36} />
            {user.status === "active" ? <Link to={localizeHref(`/u/${user.publicId}`)} className={`${textLinkClass} break-words`}>
              {user.name} · #{user.publicId}
            </Link> : <span className="break-words font-medium">{user.name} · #{user.publicId}</span>}
          </div>
          <span className="community-status">{accountLabel(user.status)}</span>
        </div>
        <p className="text-sm text-muted-foreground">{m.dash_user_charts({ total: String(user.charts), published: String(user.publicCharts) })}</p>
        <p className="text-xs text-muted-foreground">{m.dash_joined_at({ date: dashDate(user.createdAt) })}</p>
        <UserQuota user={user} onSaved={onSaved} />
      </li>)}
    </ul> : <DashEmpty>{filtered ? m.dash_users_no_matches() : m.dash_empty()}</DashEmpty>}
    <DashPager base="/dash/users" nextCursor={page.nextCursor} />
  </section>;
}

type QuotaValues = Pick<DashUser, "chartQuotaBytes" | "chartQuotaOverrideBytes">;

function UserQuota({ user, onSaved }: { user: DashUser; onSaved: (user: DashUser) => Promise<void> }) {
  const [recent, setRecent] = useState<QuotaValues>();
  const [draft, setDraft] = useState<string>();
  const [status, setStatus] = useState<"idle" | "pending" | "saved" | "error">("idle");
  const { chartQuotaBytes: quota, chartQuotaOverrideBytes: override } = recent ?? user;
  const input = draft ?? (override === null ? "" : String(override / CHART_GIB));
  const gib = Number(input);
  const bytes = Math.round(gib * CHART_GIB);
  const valid = input.trim() !== "" && Number.isSafeInteger(bytes) && gib >= 0 && (gib === 0 || bytes > 0);
  const used = user.chartUsedBytes;
  const usage = m.dash_chart_quota_usage({ used: dashBytes(used), quota: dashBytes(quota) });
  const usageStatus = used >= quota ? "at_limit" : used >= quota * (DASH_USER_NEAR_QUOTA_PERCENT / 100) ? "near_limit" : null;

  async function save(nextOverride: number | null) {
    if (status === "pending" || nextOverride === override) return;
    setStatus("pending");
    try {
      const saved = await dashApi(getBrowserApi()).setUserQuota(user.publicId, nextOverride);
      setRecent(saved);
      setDraft(undefined);
    } catch {
      setStatus("error");
      return;
    }
    await onSaved(user);
    setRecent(undefined);
    setStatus("saved");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid) void save(bytes);
  }

  return <div className="grid gap-2 border-t pt-3">
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm tabular-nums">{usage}</p>
      <span className="community-status">{quotaLabel(override === null ? "default" : "custom")}</span>
      {usageStatus ? <span className="community-status is-warning">{quotaLabel(usageStatus)}</span> : null}
    </div>
    {quota > 0 ? <meter className="h-3 w-full" aria-label={usage}
      min={0} max={1} low={DASH_USER_NEAR_QUOTA_PERCENT / 100} high={0.99} optimum={0} value={Math.min(used / quota, 1)} /> : null}
    <details>
      <summary className="w-fit cursor-pointer py-1 text-sm font-medium">{m.dash_users_change_quota()}</summary>
      <form onSubmit={submit} className="grid gap-2 pt-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm">
            {m.dash_chart_quota_label()}
            <Input type="number" min={0} step="any" value={input} placeholder={String(DEFAULT_CHART_QUOTA_BYTES / CHART_GIB)}
              disabled={status === "pending"} onChange={event => { setDraft(event.target.value); setStatus("idle"); }} />
          </label>
          <Button size="sm" type="submit" disabled={!valid || status === "pending" || bytes === override}>
            {status === "pending" ? m.dash_submitting() : m.dash_chart_quota_save()}
          </Button>
          {override !== null ? <Button size="sm" type="button" variant="outline" disabled={status === "pending"}
            onClick={() => void save(null)}>{m.dash_users_quota_reset()}</Button> : null}
        </div>
        <p className="text-xs text-muted-foreground">{m.dash_chart_quota_hint({ quota: dashBytes(DEFAULT_CHART_QUOTA_BYTES) })}</p>
        {status === "saved" ? <p className="text-sm">{m.dash_chart_quota_saved()}</p> : null}
        {status === "error" ? <p role="alert" className="text-sm text-destructive">{m.dash_chart_quota_error()}</p> : null}
      </form>
    </details>
  </div>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

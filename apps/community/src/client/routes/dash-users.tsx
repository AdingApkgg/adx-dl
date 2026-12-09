import { Select } from "@/client/components/ui/form-controls";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { type FormEvent, useState } from "react";
import { Link, useRevalidator, useSearchParams } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { CHART_GIB, DEFAULT_CHART_QUOTA_BYTES } from "@/shared/charts";
import type { DashUser } from "@/shared/dash";
import {
  DASH_USER_NEAR_QUOTA_PERCENT, DASH_USER_SEARCH_LIMIT,
  type DashUserQuotaFilter, dashUserQuotaFilters, dashUserStatuses,
} from "@/shared/dash-users";
import { Avatar } from "../components/avatar";
import { DashEmpty, DashError, DashFilter, DashFilterField, DashPager, DashTag, DashViewHeading } from "../components/dash-ui";
import { textLinkClass } from "../components/page-title";
import { dashBytes, loadDash } from "../lib/dash";
import { useViewerDateFormatter } from "../lib/local-time";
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
  const formatDate = useViewerDateFormatter();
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

  return <section className="dash-view" aria-labelledby="dash-users-heading">
    <DashViewHeading title={m.dash_users()} description={m.dash_users_hint()} count={page.items.length} id="dash-users-heading" />
    <DashFilter key={JSON.stringify(filters)} action={base} label={m.dash_users_search()}>
      <DashFilterField id="dash-users-q" label={m.dash_users_search()} search>
        <Input type="search" id="dash-users-q" name="q" defaultValue={filters.q} maxLength={DASH_USER_SEARCH_LIMIT}
          placeholder={m.dash_users_search_hint()} className="min-h-11" />
      </DashFilterField>
      <DashFilterField id="dash-users-status" label={m.dash_users_status()}>
        <Select id="dash-users-status" name="status" defaultValue={filters.status ?? ""}>
          <option value="">{m.dash_users_all_statuses()}</option>
          {dashUserStatuses.map(status => <option key={status} value={status}>{accountLabel(status)}</option>)}
        </Select>
      </DashFilterField>
      <DashFilterField id="dash-users-quota" label={m.dash_users_quota_filter()}>
        <Select id="dash-users-quota" name="quota" defaultValue={filters.quota ?? ""}>
          <option value="">{m.dash_users_all_quotas()}</option>
          {dashUserQuotaFilters.map(quota => <option key={quota} value={quota}>{quotaLabel(quota)}</option>)}
        </Select>
      </DashFilterField>
      <div className="dash-filter-actions">
        <Button type="submit" className="min-h-11">{m.dash_users_apply()}</Button>
        {filtered ? <Button asChild variant="outline" className="min-h-11">
          <Link to={base}>{m.ui_clear_filters()}</Link>
        </Button> : null}
      </div>
    </DashFilter>
    <p className="sr-only" role="status">{notice}</p>
    {page.items.length ? <ul className="dash-record-list">
      {page.items.map(user => <li key={user.publicId}><article className="dash-record">
        <div className="dash-record-header">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar id={user.publicId} name={user.name} image={user.image} size={36} />
            {user.status === "active" ? <Link to={localizeHref(`/u/${user.publicId}`)} className={`${textLinkClass} dash-record-title`}>
              {user.name} · #{user.publicId}
            </Link> : <span className="dash-record-title">{user.name} · #{user.publicId}</span>}
          </div>
          <DashTag tone={user.status === "active" ? "success" : "warning"}>{accountLabel(user.status)}</DashTag>
        </div>
        <div className="dash-record-meta flex flex-wrap gap-x-3 gap-y-1">
          <p>{m.dash_user_charts({ total: String(user.charts), published: String(user.publicCharts) })}</p>
          <p>{m.dash_joined_at({ date: formatDate(user.createdAt) })}</p>
        </div>
        <UserQuota user={user} onSaved={onSaved} />
      </article></li>)}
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

  return <div className="grid gap-2">
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-base tabular-nums">{usage}</p>
      <DashTag tone={override === null ? "neutral" : "info"}>{quotaLabel(override === null ? "default" : "custom")}</DashTag>
      {usageStatus ? <DashTag tone={usageStatus === "at_limit" ? "danger" : "warning"}>{quotaLabel(usageStatus)}</DashTag> : null}
    </div>
    {quota > 0 ? <meter className="dash-meter" aria-label={usage}
      min={0} max={1} low={DASH_USER_NEAR_QUOTA_PERCENT / 100} high={0.99} optimum={0} value={Math.min(used / quota, 1)} /> : null}
    <details className="dash-disclosure">
      <summary>{m.dash_users_change_quota()}</summary>
      <form onSubmit={submit} className="dash-disclosure-content">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-base">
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
        <p className="text-base text-muted-foreground">{m.dash_chart_quota_hint({ quota: dashBytes(DEFAULT_CHART_QUOTA_BYTES) })}</p>
        {status === "saved" ? <p className="text-base"><DashTag tone="success">{m.dash_chart_quota_saved()}</DashTag></p> : null}
        {status === "error" ? <p role="alert" className="text-base text-destructive">{m.dash_chart_quota_error()}</p> : null}
      </form>
    </details>
  </div>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

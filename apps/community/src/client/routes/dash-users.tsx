import { Button } from "@astrodx/ui/components/button";
import { Input } from "@astrodx/ui/components/input";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { CHART_GIB, DEFAULT_CHART_QUOTA_BYTES } from "@/shared/charts";
import type { DashUser } from "@/shared/dash";
import { DashError, DashPager, DashViewHeading, DashEmpty } from "../components/dash-ui";
import { textLinkClass } from "../components/page-title";
import { dashBytes, dashDate, loadDash } from "../lib/dash";
import { getBrowserApi } from "../lib/browser";
import { dashApi } from "../queries/dash";
import type { Route } from "./+types/dash-users";
export { headers, shouldRevalidate } from "../lib/dash";
export async function loader({ context, url }: Route.LoaderArgs) { return loadDash(context, url, api => api.users(url.searchParams.get("cursor") || undefined)); }
export default function DashUsers({ loaderData: page }: Route.ComponentProps) {
  return <section className="space-y-4" aria-labelledby="dash-users-heading">
    <DashViewHeading title={m.dash_users()} description={m.dash_users_hint()} count={page.items.length} id="dash-users-heading" />

    {page.items.length ? <ul className="grid list-none gap-3 p-0 lg:grid-cols-2">{page.items.map(user => <li key={user.publicId} className="min-w-0 space-y-2 rounded-xl border p-4">
      <div className="flex flex-wrap justify-between gap-2"><Link to={localizeHref(`/u/${user.publicId}`)} className={`${textLinkClass} break-words`}>{user.name} · #{user.publicId}</Link><span className="text-xs text-muted-foreground">{user.status === "active" ? m.dash_account_active() : m.dash_account_pending()}</span></div>
      <p className="text-sm text-muted-foreground">{m.dash_user_charts({ total: String(user.charts), published: String(user.publicCharts) })}</p>
      <p className="text-xs text-muted-foreground">{m.dash_joined_at({ date: dashDate(user.createdAt) })}</p>
      <UserQuota user={user} />
    </li>)}</ul> : <DashEmpty>{m.dash_empty()}</DashEmpty>}
    <DashPager base="/dash/users" nextCursor={page.nextCursor} />
  </section>;
}

function UserQuota({ user }: { user: DashUser }) {
  const [override, setOverride] = useState(user.chartQuotaOverrideBytes);
  const [quota, setQuota] = useState(user.chartQuotaBytes);
  const [input, setInput] = useState(override === null ? "" : String(override / CHART_GIB));
  const [status, setStatus] = useState<"idle" | "pending" | "saved" | "error">("idle");
  const nextOverride = input.trim() ? Math.round(Number(input) * CHART_GIB) : null;
  const valid = nextOverride === null || (Number.isSafeInteger(nextOverride) && nextOverride >= 0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || status === "pending" || nextOverride === override) return;
    setStatus("pending");
    try {
      const saved = await dashApi(getBrowserApi()).setUserQuota(user.publicId, nextOverride);
      setQuota(saved.chartQuotaBytes);
      setOverride(saved.chartQuotaOverrideBytes);
      setInput(saved.chartQuotaOverrideBytes === null ? "" : String(saved.chartQuotaOverrideBytes / CHART_GIB));
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return <form onSubmit={submit} className="grid gap-2 border-t pt-3">
    <p className="text-sm">{m.dash_chart_quota_usage({ used: dashBytes(user.chartUsedBytes), quota: dashBytes(quota) })}</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid min-w-0 flex-1 gap-1 text-sm">
        {m.dash_chart_quota_label()}
        <Input type="number" min={0} step="any" value={input} placeholder={String(DEFAULT_CHART_QUOTA_BYTES / CHART_GIB)}
          disabled={status === "pending"} onChange={event => { setInput(event.target.value); setStatus("idle"); }} />
      </label>
      <Button size="sm" type="submit" disabled={!valid || status === "pending" || nextOverride === override}>
        {status === "pending" ? m.dash_submitting() : m.dash_chart_quota_save()}
      </Button>
    </div>
    <p className="text-xs text-muted-foreground">{m.dash_chart_quota_hint({ quota: dashBytes(DEFAULT_CHART_QUOTA_BYTES) })}</p>
    {status === "saved" ? <p role="status" className="text-sm">{m.dash_chart_quota_saved()}</p> : null}
    {status === "error" ? <p role="alert" className="text-sm text-destructive">{m.dash_chart_quota_error()}</p> : null}
  </form>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

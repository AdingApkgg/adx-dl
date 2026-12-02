import { Card, CardContent, CardHeader, CardTitle } from "@astrodx/ui/components/card";
import { ArrowUpRightIcon, BarChart3Icon, HardDriveIcon, Settings2Icon, ShieldCheckIcon } from "lucide-react";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { DashError, DashFacts, DashSection, DashViewHeading } from "../components/dash-ui";
import { textLinkClass } from "../components/page-title";
import { dashBytes, dashDate, loadDash } from "../lib/dash";
import type { Route } from "./+types/dash-overview";

export { headers, shouldRevalidate } from "../lib/dash";
export async function loader({ context, url }: Route.LoaderArgs) {
  return loadDash(context, url, api => api.overview());
}

export default function DashOverview({ loaderData: overview }: Route.ComponentProps) {
  const number = new Intl.NumberFormat(getLocale());
  const queue = [
    { label: m.dash_overview_pending_feedback(), value: overview.pendingFeedback, href: "/dash/feedback?queue=waiting" },
    { label: m.dash_overview_pending_reports(), value: overview.openChartReports, href: "/dash/reports?status=open" },
    { label: m.dash_overview_pending_appeals(), value: overview.openAppeals, href: "/dash/appeals?status=open" },
    { label: m.dash_users_pending(), value: overview.pendingDeletionUsers, href: "/dash/users?status=pending_deletion" },
  ];
  const totals = [
    { label: m.dash_users_total(), value: overview.users, href: "/dash/users" },
    { label: m.dash_public_total(), value: overview.publicCharts, href: "/dash/charts?status=public" },
    { label: m.dash_moderated_total(), value: overview.moderatedCharts, href: "/dash/charts?status=moderated" },
    { label: m.dash_overview_open_surveys(), value: overview.openSurveys, href: "/dash/feedback?queue=open-surveys" },
  ];
  const shortcuts = [
    { icon: Settings2Icon, href: "/dash/users?quota=near_limit", title: m.dash_overview_check_quotas(), description: m.dash_overview_check_quotas_hint() },
    { icon: HardDriveIcon, href: "/dash/media", title: m.dash_media_title(), description: m.dash_media_hint() },
    { icon: BarChart3Icon, href: "/dash/stats", title: m.stats_title(), description: m.stats_dash_hint() },
    { icon: ShieldCheckIcon, href: "/dash/status", title: m.dash_status(), description: m.ui_admin_status_hint() },
  ];
  return <section className="space-y-6" aria-label={m.dash_overview()}>
    <DashViewHeading title={m.dash_overview()} description={m.ui_admin_overview_hint()} />
    <DashSection title={m.dash_overview_queue()}>
      <ul className="grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-4">
        {queue.map(item => <li key={item.href}>
          <Link to={localizeHref(item.href)} className="flex h-full min-h-14 items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-sm font-medium hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2">
            <span>{item.label}</span>
            <span className={item.value > 0 ? "rounded-md bg-primary/15 px-2 py-1 font-semibold tabular-nums text-primary" : "px-2 py-1 tabular-nums text-muted-foreground"}>
              {number.format(item.value)}
            </span>
          </Link>
        </li>)}
      </ul>
    </DashSection>
    <DashSection title={m.dash_overview_totals()}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {totals.map(item => <Card key={item.href}>
          <CardHeader><CardTitle asChild><h3 className="text-sm">
            <Link to={localizeHref(item.href)} className={textLinkClass}>{item.label}</Link>
          </h3></CardTitle></CardHeader>
          <CardContent><p className="text-3xl font-semibold tabular-nums">{number.format(item.value)}</p></CardContent>
        </Card>)}
      </div>
    </DashSection>
    <nav className="grid gap-3 sm:grid-cols-2" aria-label={m.ui_admin_shortcuts()}>
      {shortcuts.map(({ icon: Icon, href, title, description }) => <Link key={href} className="community-admin-shortcut" to={localizeHref(href)}>
        <span className="flex items-center gap-2 font-semibold">
          <Icon className="size-4 shrink-0" aria-hidden="true" />{title}<ArrowUpRightIcon className="size-4" aria-hidden="true" />
        </span>
        <span className="text-sm leading-6 text-muted-foreground">{description}</span>
      </Link>)}
    </nav>
    <DashSection title={m.ui_admin_details()}><DashFacts rows={[
      { label: m.dash_users_active(), value: overview.activeUsers },
      { label: m.dash_uploads_active(), value: overview.activeUploads },
      { label: m.dash_original_bytes(), value: dashBytes(overview.originalBytes) },
      { label: m.dash_derived_bytes(), value: dashBytes(overview.derivedBytes) },
      { label: m.dash_captured_at(), value: dashDate(overview.capturedAt) },
    ]} /></DashSection>
  </section>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

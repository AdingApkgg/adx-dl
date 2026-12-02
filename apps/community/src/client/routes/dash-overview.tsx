import { ArrowUpRightIcon, BarChart3Icon, HardDriveIcon, Settings2Icon, ShieldCheckIcon } from "lucide-react";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { DashError, DashFacts, DashSection, DashTag, DashViewHeading } from "../components/dash-ui";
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
  return <section className="dash-view" aria-label={m.dash_overview()}>
    <DashViewHeading title={m.dash_overview()} description={m.ui_admin_overview_hint()} />
    <DashSection title={m.dash_overview_queue()}>
      <ul className="dash-queue-grid">
        {queue.map(item => <li key={item.href}>
          <Link to={localizeHref(item.href)} className="dash-queue-link" data-pending={item.value > 0}>
            <span className="dash-queue-label">{item.label}</span>
            <DashTag tone={item.value > 0 ? "warning" : "neutral"}>{number.format(item.value)}</DashTag>
          </Link>
        </li>)}
      </ul>
    </DashSection>
    <DashSection title={m.dash_overview_totals()}>
      <ul className="dash-metric-grid">
        {totals.map(item => <li key={item.href}>
          <Link className="dash-metric" to={localizeHref(item.href)}>
            <span className="dash-metric-title">{item.label}</span>
            <strong className="dash-metric-value">{number.format(item.value)}</strong>
          </Link>
        </li>)}
      </ul>
    </DashSection>
    <nav className="dash-shortcut-grid" aria-label={m.ui_admin_shortcuts()}>
      {shortcuts.map(({ icon: Icon, href, title, description }) => <Link key={href} className="dash-shortcut" to={localizeHref(href)}>
        <span className="dash-action-icon" aria-hidden="true"><Icon className="size-4" /></span>
        <div className="dash-shortcut-copy">
          <strong>{title}<ArrowUpRightIcon className="size-3.5 shrink-0" aria-hidden="true" /></strong>
          <p>{description}</p>
        </div>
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

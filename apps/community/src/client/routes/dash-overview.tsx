import { ChevronRightIcon } from "lucide-react";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { DashError, DashFacts, DashSection, DashViewHeading } from "../components/dash-ui";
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
  return <section className="dash-view" aria-label={m.dash_overview()}>
    <DashViewHeading title={m.dash_overview()} description={m.ui_admin_overview_hint()} />
    <DashSection title={m.dash_overview_queue()}>
      <ul className="dash-queue-list">
        {queue.map(item => <li key={item.href}>
          <Link to={localizeHref(item.href)} className="dash-queue-link" data-pending={item.value > 0}>
            <span>{item.label}</span>
            <span className="dash-queue-count">{number.format(item.value)}</span>
            <ChevronRightIcon className="size-4" aria-hidden="true" />
          </Link>
        </li>)}
      </ul>
      <Link className="dash-text-action" to={localizeHref("/dash/users?quota=near_limit")}>{m.dash_overview_check_quotas()}</Link>
    </DashSection>
    <DashSection title={m.dash_overview_totals()}>
      <dl className="dash-overview-totals">
        {totals.map(item => <div key={item.href}>
          <dt><Link to={localizeHref(item.href)}>{item.label}</Link></dt>
          <dd>{number.format(item.value)}</dd>
        </div>)}
      </dl>
    </DashSection>
    <details className="dash-disclosure">
      <summary>{m.ui_admin_details()}</summary>
      <div className="dash-disclosure-content">
        <DashFacts rows={[
          { label: m.dash_users_active(), value: overview.activeUsers },
          { label: m.dash_uploads_active(), value: overview.activeUploads },
          { label: m.dash_original_bytes(), value: dashBytes(overview.originalBytes) },
          { label: m.dash_derived_bytes(), value: dashBytes(overview.derivedBytes) },
          { label: m.dash_captured_at(), value: dashDate(overview.capturedAt) },
        ]} />
      </div>
    </details>
  </section>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

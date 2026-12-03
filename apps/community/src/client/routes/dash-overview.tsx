import { ChevronRightIcon, FlagIcon, MessageSquareIcon, ShieldCheckIcon, UsersIcon } from "@/client/components/ui/icons";
import { NavigationLink } from "@/client/components/ui/navigation-link";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { DashError, DashFacts, DashSection, DashViewHeading } from "../components/dash-ui";
import { dashBytes, loadDash } from "../lib/dash";
import { useViewerDateFormatter } from "../lib/local-time";
import type { Route } from "./+types/dash-overview";

export { headers, shouldRevalidate } from "../lib/dash";
export async function loader({ context, url }: Route.LoaderArgs) {
  return loadDash(context, url, api => api.overview());
}

export default function DashOverview({ loaderData: overview }: Route.ComponentProps) {
  const formatDate = useViewerDateFormatter();
  const number = new Intl.NumberFormat(getLocale());
  const queue = [
    { label: m.dash_overview_pending_feedback(), icon: MessageSquareIcon, value: overview.pendingFeedback, href: "/dash/feedback?queue=waiting" },
    { label: m.dash_overview_pending_reports(), icon: FlagIcon, value: overview.openChartReports, href: "/dash/reports?status=open" },
    { label: m.dash_overview_pending_appeals(), icon: ShieldCheckIcon, value: overview.openAppeals, href: "/dash/appeals?status=open" },
    { label: m.dash_users_pending(), icon: UsersIcon, value: overview.pendingDeletionUsers, href: "/dash/users?status=pending_deletion" },
  ];
  const totals = [
    { label: m.dash_users_total(), value: overview.users, href: "/dash/users" },
    { label: m.dash_public_total(), value: overview.publicCharts, href: "/dash/charts?status=public" },
    { label: m.dash_moderated_total(), value: overview.moderatedCharts, href: "/dash/charts?status=moderated" },
    { label: m.dash_overview_open_surveys(), value: overview.openSurveys, href: "/dash/feedback?queue=open-surveys" },
  ];
  return <section className="dash-view" aria-label={m.dash_overview()}>
    <DashViewHeading title={m.dash_overview()} description={m.ui_admin_overview_hint()} />
    <div className="dash-overview-grid">
      <DashSection title={m.dash_overview_queue()} className="dash-overview-panel dash-queue-panel">
        <ul className="dash-queue-list">
          {queue.map(({ label, value, href, icon: Icon }) => <li key={href}>
            <NavigationLink to={localizeHref(href)} className="dash-queue-link" data-pending={value > 0}>
              <Icon className="dash-queue-icon" aria-hidden="true" />
              <span>{label}</span>
              <span className="dash-queue-count">{number.format(value)}</span>
              <ChevronRightIcon className="dash-queue-chevron" aria-hidden="true" />
            </NavigationLink>
          </li>)}
        </ul>
        <NavigationLink className="dash-text-action" to={localizeHref("/dash/users?quota=near_limit")}>{m.dash_overview_check_quotas()}</NavigationLink>
      </DashSection>
      <DashSection title={m.dash_overview_totals()} className="dash-overview-panel">
        <dl className="dash-overview-totals">
          {totals.map(item => <div key={item.href}>
            <dt><NavigationLink to={localizeHref(item.href)}>{item.label}</NavigationLink></dt>
            <dd>{number.format(item.value)}</dd>
          </div>)}
        </dl>
      </DashSection>
    </div>
    <details className="dash-disclosure">
      <summary>{m.ui_admin_details()}</summary>
      <div className="dash-disclosure-content">
        <DashFacts rows={[
          { label: m.dash_users_active(), value: overview.activeUsers },
          { label: m.dash_uploads_active(), value: overview.activeUploads },
          { label: m.dash_original_bytes(), value: dashBytes(overview.originalBytes) },
          { label: m.dash_derived_bytes(), value: dashBytes(overview.derivedBytes) },
          { label: m.dash_captured_at(), value: formatDate(overview.capturedAt) },
        ]} />
      </div>
    </details>
  </section>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

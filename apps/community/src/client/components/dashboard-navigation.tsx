import { Button } from "@/client/components/ui/button";
import { ChevronDownIcon, FileIcon, LayoutDashboardIcon, Settings2Icon, ShieldCheckIcon, type CommunityIcon } from "@/client/components/ui/icons";
import { NavigationLink } from "@/client/components/ui/navigation-link";
import { useId, useState } from "react";
import { useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";

type NavItem = { href: string; label: string };

export function DashboardNavigation() {
  const { pathname } = useLocation();
  const id = useId();
  const [expandedPath, setExpandedPath] = useState<string>();
  const expanded = expandedPath === pathname;
  const groups: { title: string; icon: CommunityIcon; items: NavItem[] }[] = [
    { title: m.ui_dash_overview(), icon: LayoutDashboardIcon, items: [
      { href: "/dash", label: m.dash_overview() },
      { href: "/dash/users", label: m.dash_users() },
      { href: "/dash/stats", label: m.stats_title() },
    ] },
    { title: m.ui_dash_content(), icon: FileIcon, items: [
      { href: "/dash/charts", label: m.dash_charts() },
      { href: "/dash/media", label: m.dash_media_title() },
      { href: "/dash/discussions", label: m.site_discussions_admin() },
      { href: "/dash/lists", label: m.library_dash_title() },
      { href: "/dash/feedback", label: m.feedback_title() },
      { href: "/dash/featured", label: m.site_featured() },
      { href: "/dash/notices", label: m.site_notices() },
    ] },
    { title: m.ui_dash_governance(), icon: ShieldCheckIcon, items: [
      { href: "/dash/governance", label: m.governance_title() },
      { href: "/dash/appeals", label: m.governance_appeals_title() },
      { href: "/dash/reports", label: m.dash_reports() },
      { href: "/dash/chat-reports", label: m.chat_admin_reports() },
      { href: "/dash/audit", label: m.governance_audit_title() },
    ] },
    { title: m.ui_dash_operations(), icon: Settings2Icon, items: [{ href: "/dash/status", label: m.dash_status() }] },
  ];
  const cleanPath = pathname.replace(/^\/(en|ja)(?=\/)/, "").replace(/\/$/, "");
  const current = groups.flatMap(group => group.items).find(({ href }) =>
    href === cleanPath || (href !== "/dash" && cleanPath.startsWith(`${href}/`)))?.label ?? m.dash_overview();
  return <div className="community-dash-nav dash-navigation">
    <Button type="button" variant="ghost" className="dash-mobile-summary" aria-label={`${m.dash_title()} · ${current}`}
      aria-controls={id} aria-expanded={expanded} onClick={() => setExpandedPath(expanded ? undefined : pathname)}>
      <span>{current}</span>
      <ChevronDownIcon className="dash-mobile-chevron" aria-hidden="true" />
    </Button>
    <div id={id} className="dash-nav-groups" data-expanded={expanded}>
      {groups.map(({ title, icon: Icon, items }) => <nav key={title} aria-label={title} className="dash-nav-group">
        <p className="dash-nav-group-title"><Icon aria-hidden="true" />{title}</p>
        <ul className="dash-nav-items">
          {items.map(({ href, label }) => <li key={href}>
            <NavigationLink to={localizeHref(href)} end={href === "/dash"} trackCurrent className="dash-nav-link"
              onClick={() => setExpandedPath(undefined)}>{label}</NavigationLink>
          </li>)}
        </ul>
      </nav>)}
    </div>
  </div>;
}

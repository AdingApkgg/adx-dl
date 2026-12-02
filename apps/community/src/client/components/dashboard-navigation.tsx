import {
  ActivityIcon, BarChart3Icon, ChevronDownIcon, ClipboardListIcon, FileImageIcon,
  FlagIcon, GavelIcon, HistoryIcon, LayoutDashboardIcon, ListMusicIcon,
  MegaphoneIcon, MessageSquareIcon, MessagesSquareIcon, MusicIcon, ShieldCheckIcon,
  SparklesIcon, UsersIcon, type LucideIcon,
} from "lucide-react";
import { NavLink, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";

type NavItem = { href: string; label: string; Icon: LucideIcon };

export function DashboardNavigation() {
  const { pathname } = useLocation();
  const groups: { title: string; items: NavItem[] }[] = [
    { title: m.ui_dash_overview(), items: [
      { href: "/dash", label: m.dash_overview(), Icon: LayoutDashboardIcon },
      { href: "/dash/users", label: m.dash_users(), Icon: UsersIcon },
      { href: "/dash/stats", label: m.stats_title(), Icon: BarChart3Icon },
    ] },
    { title: m.ui_dash_content(), items: [
      { href: "/dash/charts", label: m.dash_charts(), Icon: MusicIcon },
      { href: "/dash/media", label: m.dash_media_title(), Icon: FileImageIcon },
      { href: "/dash/discussions", label: m.site_discussions_admin(), Icon: MessagesSquareIcon },
      { href: "/dash/lists", label: m.library_dash_title(), Icon: ListMusicIcon },
      { href: "/dash/feedback", label: m.feedback_title(), Icon: MessageSquareIcon },
      { href: "/dash/featured", label: m.site_featured(), Icon: SparklesIcon },
      { href: "/dash/notices", label: m.site_notices(), Icon: MegaphoneIcon },
    ] },
    { title: m.ui_dash_governance(), items: [
      { href: "/dash/governance", label: m.governance_title(), Icon: ShieldCheckIcon },
      { href: "/dash/appeals", label: m.governance_appeals_title(), Icon: GavelIcon },
      { href: "/dash/reports", label: m.dash_reports(), Icon: FlagIcon },
      { href: "/dash/audit", label: m.governance_audit_title(), Icon: HistoryIcon },
    ] },
    { title: m.ui_dash_operations(), items: [{ href: "/dash/status", label: m.dash_status(), Icon: ActivityIcon }] },
  ];
  const cleanPath = pathname.replace(/^\/(en|ja)(?=\/)/, "").replace(/\/$/, "");
  const current = groups.flatMap(group => group.items).find(({ href }) =>
    href === cleanPath || (href !== "/dash" && cleanPath.startsWith(`${href}/`)))?.label ?? m.dash_overview();
  const links = groups.map(group => <nav key={group.title} aria-label={group.title} className="dash-nav-group">
    <p className="dash-nav-group-title">{group.title}</p>
    {group.items.map(({ href, label, Icon }) => <NavLink key={href} to={localizeHref(href)} end={href === "/dash"} className="dash-nav-link">
      <Icon aria-hidden="true" /><span className="dash-nav-text">{label}</span>
    </NavLink>)}
  </nav>);
  return <aside className="community-dash-nav">
    <div className="dash-nav-panel hidden lg:block">{links}</div>
    <details key={pathname} className="community-mobile-sections lg:hidden">
      <summary className="dash-mobile-summary">
        <ClipboardListIcon aria-hidden="true" />
        <span className="min-w-0 flex-1">{m.dash_title()} <strong className="ms-1">{current}</strong></span>
        <ChevronDownIcon className="dash-mobile-chevron" aria-hidden="true" />
      </summary>
      <div className="dash-nav-mobile-links">{links}</div>
    </details>
  </aside>;
}

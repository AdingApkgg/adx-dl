import { Nav, NavSectionHeader } from "@fluentui/react-components";
import { useLocation } from "react-router";
import { BarChart3Icon, BookOpenIcon, CompassIcon, DownloadIcon, MegaphoneIcon, MessageSquarePlusIcon, ShieldCheckIcon, TagsIcon, TrophyIcon, UsersIcon } from "@/client/components/ui/icons";
import { currentNavHref, NavigationItem } from "@/client/components/ui/navigation-link";
import { SheetClose } from "@/client/components/ui/sheet";
import { m } from "@/paraglide/messages.js";
import { deLocalizeHref, localizeHref } from "@/paraglide/runtime.js";
import { SiteNoticeBadge } from "./site-notice-status";

// 桌面左栏和手机导航抽屉共用入口，避免两种布局的页面列表分叉。
export function SecondaryNavigation({ closeOnSelect = false, workspace = false }: { closeOnSelect?: boolean; workspace?: boolean }) {
  const path = deLocalizeHref(useLocation().pathname);
  const groups = [
    { label: m.ui_group_explore(), items: [
      { href: "/discover", label: m.discovery_title(), icon: CompassIcon },
      { href: "/leaderboard", label: m.leaderboard_title(), icon: TrophyIcon },
      { href: "/authors", label: m.discovery_authors(), icon: UsersIcon },
      { href: "/tags", label: m.discovery_tags(), icon: TagsIcon },
    ] },
    { label: m.ui_group_site(), items: [
      { href: "/notices", label: m.site_notices(), icon: MegaphoneIcon },
      { href: "/feedback", label: m.feedback_title(), icon: MessageSquarePlusIcon },
      { href: "/stats", label: m.stats_title(), icon: BarChart3Icon },
      { href: "/help", label: m.site_help(), icon: BookOpenIcon },
      ...(!workspace ? [{ href: "/downloads", label: m.download_title(), icon: DownloadIcon }] : []),
      { href: "/privacy", label: m.privacy_link(), icon: ShieldCheckIcon },
    ] },
  ];
  return <>{groups.map(group => <Nav key={group.label} role="navigation" aria-label={group.label} className="community-nav-group" density="small" selectedValue={currentNavHref(path, group.items)}>
    <NavSectionHeader className="community-nav-label">{group.label}</NavSectionHeader>
    {group.items.map(({ href, label, icon: Icon }) => {
      const link = <NavigationItem key={href} value={href} to={localizeHref(href)} icon={<Icon aria-hidden="true" />}>{label}{href === "/notices" ? <SiteNoticeBadge /> : null}</NavigationItem>;
      return closeOnSelect ? <SheetClose key={href} asChild>{link}</SheetClose> : link;
    })}
  </Nav>)}</>;
}

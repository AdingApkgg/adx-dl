import { BrandMark } from "@astrodx/ui/components/brand-mark";
import { Link as KumoLink, Toolbar } from "@cloudflare/kumo";
import { Separator } from "@cloudflare/kumo/primitives/separator";
import { CompassIcon, DownloadIcon, FileMusicIcon, HeartHandshakeIcon, LibraryIcon, MegaphoneIcon, MenuIcon, MessageSquareIcon, UsersIcon, SearchIcon, UploadIcon, ArrowUpRightIcon } from "@/client/components/ui/icons";
import { type MouseEvent, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import { Button } from "@/client/components/ui/button";
import { NavigationItem, NavigationLink } from "@/client/components/ui/navigation-link";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/client/components/ui/sheet";
import { m } from "@/paraglide/messages.js";
import { deLocalizeHref, getLocale, localizeHref } from "@/paraglide/runtime.js";
import { mainSiteHref } from "../lib/locale-href";
import { primarySection } from "../lib/site-navigation";
import { getRenderApi } from "../lib/browser";
import { meQuery } from "../queries/me";
import { AccountMenu } from "./account-menu";
import { LanguageMenu, LanguageOptions } from "./language-menu";
import { SettingsSheet } from "./settings-sheet";
import { OnlineIndicator } from "./online-indicator";
import { NotificationIndicator } from "./notification-indicator";
import { SecondaryNavigation } from "./secondary-navigation";
import { SiteNoticeBadge } from "./site-notice-status";
import { WorkspaceLinks } from "./workspace-navigation";

function primaryItems() {
  return [
    { key: "discover", href: "/", label: m.ui_nav_discover(), icon: CompassIcon },
    { key: "charts", href: "/charts", label: m.ui_nav_charts(), icon: FileMusicIcon },
    { key: "lists", href: "/lists", label: m.ui_nav_lists(), icon: LibraryIcon },
    { key: "forum", href: "/forum", label: m.site_forum(), icon: MessageSquareIcon },
    { key: "room", href: "/room", label: m.room_title(), icon: UsersIcon },
  ] as const;
}

function focusCurrentSearch(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const destination = new URL(event.currentTarget.href);
  if (destination.pathname !== window.location.pathname) return;
  const input = document.querySelector<HTMLInputElement>("[data-community-search]");
  if (!input) return;
  event.preventDefault();
  input.focus();
}

function PrimaryNavigation({ drawer = false, compact = false }: { drawer?: boolean; compact?: boolean }) {
  const active = primarySection(deLocalizeHref(useLocation().pathname));
  const search = <NavigationItem
    to={localizeHref("/search?focus=search")}
    prefetch="intent"
    onClick={drawer ? undefined : focusCurrentSearch}
    icon={<SearchIcon aria-hidden="true" />}
    aria-label={compact ? m.discovery_search_label() : undefined}
    title={compact ? m.discovery_search_label() : undefined}
  >
    {compact ? null : m.discovery_search_label()}
  </NavigationItem>;
  return <nav aria-label={m.site_navigation()} className={compact ? "community-primary-navigation is-compact" : "community-primary-navigation"}>
    {drawer ? <SheetClose asChild>{search}</SheetClose> : search}
    {primaryItems().map(({ key, href, label, icon: Icon }) => {
      const link = <NavigationItem key={key} aria-current={active === key ? "page" : undefined} to={localizeHref(href)} prefetch={key === "room" ? undefined : "intent"} icon={<Icon aria-hidden="true" />}
        aria-label={compact ? label : undefined} title={compact ? label : undefined}>
        {compact ? null : label}
      </NavigationItem>;
      return drawer ? <SheetClose key={key} asChild>{link}</SheetClose> : link;
    })}
  </nav>;
}

function MoreNavigation({ workspace, libraryHref, current = false, iconOnly = false }: { workspace: boolean; libraryHref: string; current?: boolean; iconOnly?: boolean }) {
  return <Sheet>
    <SheetTrigger asChild>
      <Button type="button" variant="ghost" size={iconOnly ? "icon" : undefined} className={iconOnly ? undefined : "community-bottom-link"} aria-label={m.ui_more()} title={m.ui_more()} data-current={current}>
        <MenuIcon aria-hidden="true" />{iconOnly ? null : <span>{m.ui_tab_more()}</span>}
      </Button>
    </SheetTrigger>
    <SheetContent closeLabel={m.ui_navigation_close()} className="community-navigation-drawer">
      <SheetHeader className="shrink-0 border-b px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))] pr-14">
        <SheetTitle>{m.site_name()}</SheetTitle><SheetDescription>{m.ui_menu_hint()}</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <PrimaryNavigation drawer />
        <SecondaryNavigation closeOnSelect workspace={workspace} />
        {workspace ? <WorkspaceLinks closeOnSelect /> : <SheetClose asChild><NavigationLink className="community-side-link" to={localizeHref(libraryHref)}><LibraryIcon aria-hidden="true" />{m.ui_nav_mine()}</NavigationLink></SheetClose>}
        <div className="space-y-4 border-t px-2 pt-4"><LanguageOptions /><div className="flex flex-wrap items-center gap-2"><SettingsSheet /><KumoLink variant="plain" className="community-side-link" href={mainSiteHref("/", getLocale())}>{m.ui_web_site()}<ArrowUpRightIcon aria-hidden="true" className="size-4" /></KumoLink></div></div>
      </div>
    </SheetContent>
  </Sheet>;
}

function SiteBrand({ showSubtitle = true }: { showSubtitle?: boolean }) {
  return <NavigationLink to={localizeHref("/")} className="community-brand" aria-label={m.site_name()}>
    <span className="community-brand-mark"><BrandMark /></span>
    <span><span className="community-brand-name">INOTE</span>{showSubtitle ? <span className="community-brand-subtitle">{m.ui_brand_subtitle()}</span> : null}</span>
  </NavigationLink>;
}

export function LoginHeader() {
  const { data: me } = useQuery(meQuery(getRenderApi()));
  return <header className="community-header">
    <a id="community-skip-link" href="#main-content" className="community-skip-link">{m.ui_skip_content()}</a>
    <div className="community-header-inner">
      <SiteBrand showSubtitle={false} />
      <div className="community-header-actions">
        <SettingsSheet />
        <MoreNavigation workspace={me?.status === "active"} libraryHref={me?.status === "pending_deletion" ? "/account-deletion" : "/me/library"} iconOnly />
        {me ? <AccountMenu /> : null}
      </div>
    </div>
  </header>;
}

export function SiteHeader({ compactRail = false }: { compactRail?: boolean }) {
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const workspace = me?.status === "active";
  const { pathname } = useLocation();
  const locale = getLocale();
  const sidebar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const nav = sidebar.current;
    if (!nav || !window.matchMedia("(min-width: 64rem)").matches) return;
    const selected = nav.querySelector<HTMLElement>('.community-nav-group [aria-current="page"]')
      ?? nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!selected) return;
    const item = selected.getBoundingClientRect(), viewport = nav.getBoundingClientRect();
    // Scroll only the navigation region; page position and focus stay intact.
    if (item.top < viewport.top) nav.scrollTop += item.top - viewport.top;
    else if (item.bottom > viewport.bottom) nav.scrollTop += item.bottom - viewport.bottom;
  }, [pathname, workspace]);
  return <><header className="community-header">
    <a id="community-skip-link" href="#main-content" className="community-skip-link">{m.ui_skip_content()}</a>
    <div className="community-header-inner">
      <div className="community-header-brand-group">
        <SiteBrand />
        <OnlineIndicator accountId={workspace ? me.id : undefined} />
      </div>
      <Toolbar className="community-header-actions" aria-label={m.site_name()}>
        {workspace ? <Button asChild size="sm" className="community-navigation-upload community-desktop-action"><Link to={localizeHref("/me/charts/new")}><UploadIcon aria-hidden="true" />{m.chart_new()}</Link></Button> : null}
        <Button asChild variant="ghost" size="icon" className="community-donation"><a href={mainSiteHref("/donate", locale)} aria-label={m.ui_support_site()} title={m.ui_support_site()}><HeartHandshakeIcon aria-hidden="true" /></a></Button>
        <Button asChild variant="ghost" size="icon" className="community-mobile-action"><Link to={localizeHref("/search?focus=search")} onClick={focusCurrentSearch} aria-label={m.discovery_search_label()} title={m.discovery_search_label()}><SearchIcon aria-hidden="true" /></Link></Button>
        <Button asChild variant="ghost" size="icon" className="community-desktop-action"><Link to={localizeHref("/downloads")} aria-label={m.download_title()} title={m.download_title()}><DownloadIcon aria-hidden="true" /></Link></Button>
        <NotificationIndicator compact />
        <Separator orientation="vertical" className="community-desktop-action h-5 border-l" />
        <div className="community-desktop-controls"><LanguageMenu /><SettingsSheet /></div>
        <div className="community-account-action"><AccountMenu /></div>
      </Toolbar>
    </div>
  </header>
    <div ref={sidebar} className="community-site-navigation hidden lg:block" data-community-navigation="sidebar">
      <PrimaryNavigation compact={compactRail} />
      {compactRail ? null : <SecondaryNavigation workspace={workspace} />}
      {workspace && !compactRail ? <WorkspaceLinks /> : null}
    </div>
  </>;
}

export function MobileNavigation() {
  const path = deLocalizeHref(useLocation().pathname);
  const active = primarySection(path);
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const items = [
    { key: "home", href: "/", label: m.ui_tab_home(), icon: CompassIcon, active: active === "discover" },
    { key: "notices", href: "/notices", label: m.ui_tab_notices(), icon: MegaphoneIcon, active: path.replace(/\/$/, "") === "/notices" },
    { key: "charts", href: "/charts?focus=search", label: m.ui_tab_search(), icon: SearchIcon, active: active === "charts" },
    { key: "forum", href: "/forum", label: m.ui_tab_community(), icon: MessageSquareIcon, active: active === "forum" },
  ];
  return (
    <nav aria-label={m.ui_mobile_navigation()} className="community-bottom-nav lg:hidden">
      {items.map(({ key, href, label, icon: Icon, active }) => (
        <NavigationLink key={key} to={localizeHref(href)} prefetch={active ? undefined : "intent"} onClick={key === "charts" ? focusCurrentSearch : undefined} aria-current={active ? "page" : undefined} className="community-bottom-link">
          <Icon aria-hidden="true" />
          <span>{label}</span>{key === "notices" ? <SiteNoticeBadge /> : null}
        </NavigationLink>
      ))}
      <MoreNavigation workspace={me?.status === "active"} libraryHref={me?.status === "pending_deletion" ? "/account-deletion" : "/me/library"} current={!items.some(item => item.active)} />
    </nav>
  );
}

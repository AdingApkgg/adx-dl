"use client";

import * as React from "react";
import { EllipsisIcon } from "lucide-react";
import Link from "next/link";

import { formatUnreadCount, useUnreadNoticeCount } from "@/components/site/notices-unread-dot";
import { DropdownMenu, DropdownMenuTrigger } from "@astrodx/ui/components/dropdown-menu";

export type TabBarLink = {
  href: string;
  label: string;
  icon: React.ReactNode;
  active: boolean;
  onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  /** Shows the unread-notice count on this tab. */
  noticeCount?: boolean;
  /** Accessible name while notices are unread, e.g. "公告，2 条未读". */
  unreadLabel?: (count: number) => string;
};

const TAB_CLASS =
  "relative flex size-full min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-xs leading-4 font-medium text-muted-foreground transition-colors hover:bg-foreground/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:text-sm aria-[current=page]:text-primary aria-[current=true]:text-sm aria-[current=true]:text-primary aria-expanded:text-sm aria-expanded:text-primary [&_svg]:size-6 [&_svg]:shrink-0";

/**
 * Elements that bring up the on-screen keyboard. Checkboxes, radios, buttons
 * and range sliders are inputs too, but focusing them doesn't.
 */
function opensKeyboard(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  if (!(target instanceof HTMLInputElement)) return false;
  return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"].includes(
    target.type
  );
}

/**
 * Hides the bar while a text field has focus. With the keyboard up the bar
 * either rides on top of it (Android) or floats mid-screen (iOS) — both eat
 * the little room left around the field being typed into. The root attribute
 * hands the bottom edge back to the floating surfaces (globals.css).
 */
function useHiddenWhileTyping(): boolean {
  const [typing, setTyping] = React.useState(false);

  React.useEffect(() => {
    const sync = () => setTyping(opensKeyboard(document.activeElement));
    // focusout fires before the next element is focused; wait a tick so
    // moving between two fields doesn't flash the bar back in between.
    const onFocusOut = () => window.setTimeout(sync, 0);
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  React.useEffect(() => {
    const root = document.documentElement;
    if (typing) root.dataset.mobileTabbar = "hidden";
    else delete root.dataset.mobileTabbar;
    return () => {
      delete root.dataset.mobileTabbar;
    };
  }, [typing]);

  return typing;
}

/**
 * Phone-only bottom navigation: four destinations plus a "more" menu.
 *
 * Below sm the header shrinks to a single row (brand, language, settings) and
 * these move here, within thumb reach. The menu is the same one the header's
 * hamburger opens at sm–lg — `menu` is that dropdown's content, built by the
 * header so both stay one list.
 *
 * z-30: above the sticky header (z-20), below the floating music player and
 * download surfaces (z-40/50, which stack above it via --floating-bottom) and
 * below every dialog and the chart preview's fullscreen layer (z-60+), which
 * therefore cover it without any special-casing.
 */
export function MobileTabBar({
  label,
  links,
  menuLabel,
  menuActive,
  menu,
}: {
  label: string;
  links: TabBarLink[];
  menuLabel: string;
  menuActive: boolean;
  menu: React.ReactNode;
}) {
  const hidden = useHiddenWhileTyping();
  const unread = useUnreadNoticeCount();

  return (
    <nav
      aria-label={label}
      data-mobile-tabbar-root=""
      hidden={hidden}
      style={{ viewTransitionName: "mobile-tabbar" }}
      className="fixed inset-x-0 bottom-0 z-30 bg-card pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      {/* Long translations can borrow room from short labels. Each tab still
          keeps a 48px target and an accessible, unabridged name. */}
      <ul className="grid h-(--mobile-tabbar-height) list-none grid-cols-[repeat(5,minmax(3rem,auto))] p-0">
        {links.map((link) => {
          const count = link.noticeCount ? unread : 0;
          return (
            <li key={link.href} className="min-w-0">
              <Link
                href={link.href}
                title={link.label}
                onClick={link.onClick}
                aria-current={link.active ? "page" : undefined}
                aria-label={count > 0 && link.unreadLabel ? link.unreadLabel(count) : undefined}
                className={TAB_CLASS}
              >
                <span aria-hidden="true" className="relative">
                  {link.icon}
                  {count > 0 ? (
                    <span className="absolute -top-1.5 -right-2.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive-strong px-1 text-[10px] leading-none font-semibold text-white tabular-nums ring-2 ring-background dark:text-neutral-950">
                      {formatUnreadCount(count)}
                    </span>
                  ) : null}
                </span>
                <span className="max-w-full truncate">{link.label}</span>
              </Link>
            </li>
          );
        })}
        <li className="min-w-0">
          <DropdownMenu>
            <DropdownMenuTrigger
              title={menuLabel}
              aria-current={menuActive ? "true" : undefined}
              className={TAB_CLASS}
            >
              <EllipsisIcon aria-hidden="true" />
              <span className="max-w-full truncate">{menuLabel}</span>
            </DropdownMenuTrigger>
            {menu}
          </DropdownMenu>
        </li>
      </ul>
    </nav>
  );
}

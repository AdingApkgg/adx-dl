import { EmptyState } from "./ui-states";
import { MotionSurface } from "./motion-ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { notificationFilterKinds, type NotificationFilterKind } from "@/shared/discussions";
import { useViewerTimeZone, viewerDay } from "../lib/local-time";

export function SocialNavigation({ view }: { view: "feed" | "following" | "followers" | "notifications" | "settings" }) {
  return <nav className="community-content-nav" aria-label={m.ui_social_navigation()}>
    {([["feed", "/me/feed", m.following_feed_title()], ["following", "/me/following", m.following_manage()], ["followers", "/me/followers", m.followers_title()], ["notifications", "/me/notifications", m.site_notifications()], ["settings", "/me/following/settings", m.social_settings()]] as const).map(([key, href, label]) => <Link key={key} to={localizeHref(href)} aria-current={view === key ? "page" : undefined}>{label}</Link>)}
  </nav>;
}

export function useSocialDayGroups<T>(items: T[], date: (item: T) => string): [string, T[]][] {
  const timeZone = useViewerTimeZone();
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const day = viewerDay(date(item), timeZone) ?? "";
    const group = groups.get(day);
    if (group) group.push(item);
    else groups.set(day, [item]);
  }
  return [...groups];
}

export function SocialEmpty({ title, children }: { title: string; children?: ReactNode }) {
  return <MotionSurface><EmptyState title={title}>{children}</EmptyState></MotionSurface>;
}

// Scope changes deliberately discard pagination; the two supported filters are independent.
export function notificationFilterHref(search: string, patch: { unread?: boolean; kind?: NotificationFilterKind | null }) {
  const old = new URLSearchParams(search), params = new URLSearchParams();
  const kind = patch.kind === undefined ? notificationFilterKinds.find(value => value === old.get("kind")) : patch.kind;
  if (patch.unread ?? old.get("unread") === "true") params.set("unread", "true");
  if (kind) params.set("kind", kind);
  return localizeHref("/me/notifications") + (params.size ? `?${params}` : "");
}

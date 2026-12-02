import { useQuery } from "@tanstack/react-query";
import { XIcon } from "@/client/components/ui/icons";
import { useEffect, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router";
import { Button } from "@/client/components/ui/button";
import { m } from "@/paraglide/messages.js";
import { deLocalizeHref, getLocale, localizeHref } from "@/paraglide/runtime.js";
import { noticeText, type PublicNotice } from "@/shared/community-site";
import { getRenderApi } from "../lib/browser";
import { siteApi } from "../queries/community-site";

const key = "adxc-site-notices-seen";
const changed = "adxc-site-notices-changed";
const scope = (notice: PublicNotice) => `${notice.id}/${notice.publication.publishedAt}`;

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(changed, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(changed, callback);
  };
}
function snapshot(): string | null {
  try { return localStorage.getItem(key) ?? "[]"; } catch { return null; }
}
function parse(value: string | null): string[] {
  try {
    const rows = JSON.parse(value ?? "[]");
    return Array.isArray(rows) ? rows.filter((row): row is string => typeof row === "string") : [];
  } catch { return []; }
}
function markSeen(notices: PublicNotice[]) {
  const old = snapshot();
  if (old === null) return;
  const updated = JSON.stringify([...new Set([...parse(old), ...notices.map(scope)])].slice(-150));
  if (old === updated) return;
  try {
    localStorage.setItem(key, updated);
    window.dispatchEvent(new Event(changed));
  } catch { /* Blocked storage does not prevent opening the announcements page. */ }
}
function useUnreadNotices() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const { data } = useQuery({
    queryKey: ["site", "notices"], queryFn: () => siteApi(getRenderApi()).notices(),
    enabled: raw !== null, staleTime: 60_000,
  });
  const seen = new Set(parse(raw));
  return raw === null ? [] : (data?.items ?? []).filter(notice => !seen.has(scope(notice)));
}
export function MarkSiteNoticesRead({ items }: { items: PublicNotice[] }) {
  useEffect(() => { markSeen(items); }, [items]);
  return null;
}
export function SiteNoticeBadge() {
  const count = useUnreadNotices().length;
  return count ? <span className="community-notice-count">
    <span className="sr-only">{m.site_unread_notices({ count: String(count) })}</span>
    <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
  </span> : null;
}
export function SiteNoticeBanner() {
  const { pathname } = useLocation();
  const notice = useUnreadNotices().find(item => item.publication.level === "important");
  if (!notice || deLocalizeHref(pathname).replace(/\/$/, "") === "/notices") return null;
  return <div className="community-notice-banner">
    <span className="min-w-0 break-words">{noticeText(notice.publication.title, getLocale()).text}</span>
    <Link className="shrink-0 underline underline-offset-4" to={`${localizeHref("/notices")}#notice-${notice.id}`}>{m.site_notice_details()}</Link>
    <Button variant="ghost" size="icon" className="size-11" aria-label={m.site_notice_dismiss()} onClick={() => markSeen([notice])}>
      <XIcon aria-hidden="true" />
    </Button>
  </div>;
}

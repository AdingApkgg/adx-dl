import { LocalTime } from "./local-time";
import { MotionSurface } from "./motion-ui";
import { LibraryIcon } from "@/client/components/ui/icons";
import { Link, useLocation } from "react-router";
import { Button } from "@/client/components/ui/button";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import type { PublicListSummary } from "@/shared/library";
import { textLinkClass } from "./page-title";

export function LibraryNavigation({ view }: { view: "lists" | "favorites" | "reports" }) {
  const items = [
    { key: "lists", href: "/me/library", label: m.library_my_lists() },
    { key: "favorites", href: "/me/favorites", label: m.my_favorites() },
    { key: "reports", href: "/me/library?view=reports", label: m.library_reports() },
  ];
  return <nav aria-label={m.ui_library_navigation()} className="community-library-tabs">
    {items.map(item => <Link key={item.key} to={localizeHref(item.href)} className="community-library-tab" aria-current={view === item.key ? "page" : undefined}>{item.label}</Link>)}
  </nav>;
}

export function PublicListCard({ list, headingLevel = 2 }: { list: PublicListSummary; headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return <MotionSurface as="article" hover className="community-list-card">
    <div className="community-section-heading">
      <span className="community-list-icon community-motion-list-icon"><LibraryIcon aria-hidden="true" className="size-5" /></span>
      <span className="community-status">#{list.publicId}</span>
    </div>
    <div className="min-w-0 space-y-2">
      <Heading className="community-list-card-title break-words font-semibold leading-snug"><Link to={localizeHref(`/lists/${list.publicId}`)} className={`${textLinkClass} block min-h-11 py-1`}>{list.name}</Link></Heading>
      <p className="line-clamp-3 whitespace-pre-wrap break-words text-base leading-6 text-muted-foreground">{list.description || m.ui_library_no_description()}</p>
    </div>
    <div className="mt-auto space-y-3 border-t pt-3">
      <div className="community-section-heading text-base">
        <Link className={`${textLinkClass} inline-flex min-h-11 min-w-0 items-center break-words`} to={localizeHref(`/u/${list.author.publicId}`)}>{list.author.name}</Link>
        <span className="community-status">{m.library_count({ count: String(list.total) })}</span>
      </div>
      <LocalTime value={list.publishedAt} className="block text-base text-muted-foreground" dateOnly label={date => m.ui_library_published_at({ date })} />
    </div>
  </MotionSurface>;
}

export function LibraryPager({ nextCursor }: { nextCursor: string | null }) {
  const location = useLocation();
  if (!nextCursor) return null;
  const params = new URLSearchParams(location.search);
  params.set("cursor", nextCursor);
  return <nav aria-label={m.library_more()} className="flex justify-center border-t pt-4"><Button asChild variant="outline" className="min-h-11"><Link to={`${location.pathname}?${params}`}>{m.library_more()}</Link></Button></nav>;
}

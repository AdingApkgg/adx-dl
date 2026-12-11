import { GuestbookView } from "@/components/site/guestbook-view";
import { buildGuestbookPageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildGuestbookPageMetadata(getRootRouteLocale());

export default function GuestbookPage() {
  return <GuestbookView locale={getRootRouteLocale()} />;
}

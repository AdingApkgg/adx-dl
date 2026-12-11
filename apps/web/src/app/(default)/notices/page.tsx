import { NoticesView } from "@/components/site/notices-view";
import { buildNoticesPageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildNoticesPageMetadata(getRootRouteLocale());

export default function NoticesPage() {
  return <NoticesView locale={getRootRouteLocale()} />;
}

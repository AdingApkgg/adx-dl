import { LinksView } from "@/components/site/links-view";
import { buildLinksPageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildLinksPageMetadata(getRootRouteLocale());

export default function LinksPage() {
  return <LinksView locale={getRootRouteLocale()} />;
}

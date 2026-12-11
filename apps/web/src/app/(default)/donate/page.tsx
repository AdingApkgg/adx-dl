import { DonateView } from "@/components/site/donate-view";
import { buildDonatePageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildDonatePageMetadata(getRootRouteLocale());

export default function DonatePage() {
  return <DonateView locale={getRootRouteLocale()} />;
}

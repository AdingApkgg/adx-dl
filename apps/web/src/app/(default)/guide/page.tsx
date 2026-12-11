import { GuideView } from "@/components/site/guide-view";
import { buildGuidePageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildGuidePageMetadata(getRootRouteLocale());

export default function GuidePage() {
  return <GuideView locale={getRootRouteLocale()} />;
}

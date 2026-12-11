import { AboutView } from "@/components/site/about-view";
import { buildAboutPageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildAboutPageMetadata(getRootRouteLocale());

export default function AboutPage() {
  return <AboutView locale={getRootRouteLocale()} />;
}

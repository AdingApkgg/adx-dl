import { LicenseView } from "@/components/site/license-view";
import { buildLicensePageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildLicensePageMetadata(getRootRouteLocale());

export default function LicensePage() {
  return <LicenseView locale={getRootRouteLocale()} />;
}

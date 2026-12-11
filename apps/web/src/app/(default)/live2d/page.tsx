import { MascotPageView } from "@/components/site/live2d/mascot-page-view";
import { buildLive2DPageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildLive2DPageMetadata(getRootRouteLocale());

export default function Live2DPage() {
  return <MascotPageView locale={getRootRouteLocale()} />;
}

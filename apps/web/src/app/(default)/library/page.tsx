import { ChartLibraryView } from "@/components/site/chart-library-view";
import { chartLibraryCopy } from "@/lib/chart-library/copy";

import { getRootRouteLocale } from "@/app/root-route-locale";

const copy = chartLibraryCopy(getRootRouteLocale());
export const metadata = {
  title: copy.title,
  description: copy.description,
  robots: { index: false, follow: true },
};

export default function ChartLibraryPage() {
  return <ChartLibraryView locale={getRootRouteLocale()} />;
}

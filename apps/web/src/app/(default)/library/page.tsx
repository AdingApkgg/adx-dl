import { ChartLibraryView } from "@/components/site/chart-library-view";
import { chartLibraryCopy } from "@/lib/chart-library/copy";

const copy = chartLibraryCopy("zh");
export const metadata = {
  title: copy.title,
  description: copy.description,
  robots: { index: false, follow: true },
};

export default function ChartLibraryPage() {
  return <ChartLibraryView locale="zh" />;
}

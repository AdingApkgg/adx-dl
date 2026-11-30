import { ChartLibraryView } from "@/components/site/chart-library-view";
import { chartLibraryCopy } from "@/lib/chart-library/copy";
import { generatePrefixedLocaleParams, getPrefixedRouteLocale } from "../route-locale";

export const dynamicParams = false;
export const generateStaticParams = generatePrefixedLocaleParams;

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const copy = chartLibraryCopy(getPrefixedRouteLocale((await params).locale));
  return {
    title: copy.title,
    description: copy.description,
    robots: { index: false, follow: true },
  };
}

export default async function LocalizedChartLibraryPage({ params }: Props) {
  return <ChartLibraryView locale={getPrefixedRouteLocale((await params).locale)} />;
}

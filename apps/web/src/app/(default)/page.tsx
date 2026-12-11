import { HomePageView } from "@/components/site/page-views";
import { readCatalog } from "@/lib/catalog";
import { buildHomePageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildHomePageMetadata(getRootRouteLocale());

export default async function Home() {
  const catalog = await readCatalog();
  return <HomePageView catalog={catalog} locale={getRootRouteLocale()} />;
}

import { ChangelogView } from "@/components/site/changelog-view";
import { readCatalog } from "@/lib/catalog";
import { buildChangelogPageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildChangelogPageMetadata(getRootRouteLocale());

export default async function ChangelogPage() {
  return <ChangelogView catalog={await readCatalog()} locale={getRootRouteLocale()} />;
}

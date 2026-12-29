import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { getRootRouteLocale } from "@/app/root-route-locale";
import { readChartSource } from "@/lib/chart-source";
import { ChartDetailPageView } from "@/components/site/page-views";
import { readEntryByRouteSlug, readRelatedEntries, readRouteSlugs } from "@/lib/catalog";
import { buildChartDetailMetadata } from "@/lib/page-metadata";

export const dynamicParams = false;

export async function generateStaticParams() {
  const slugs = await readRouteSlugs();
  return slugs.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = await readEntryByRouteSlug(slug);

  if (!entry) {
    notFound();
  }

  return buildChartDetailMetadata(getRootRouteLocale(), entry);
}

export default async function ChartDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const entry = await readEntryByRouteSlug(slug);

  if (!entry) {
    notFound();
  }

  const [related, source] = await Promise.all([readRelatedEntries(entry), readChartSource(entry.short_id)]);
  return <ChartDetailPageView source={source} entry={entry} related={related} locale={getRootRouteLocale()} />;
}

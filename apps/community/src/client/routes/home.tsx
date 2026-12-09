import { Toolbar } from "@cloudflare/kumo";
import { Suspense } from "react";
import { Await, Link } from "react-router";

import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import type { ApiClient } from "@/shared/api-client";
import type { PublicChartsPageDto } from "@/shared/charts";
import type { FeaturedState, NoticePage, PublicNotice } from "@/shared/community-site";
import type { StatsRanking } from "@/shared/community-stats";
import type { DiscoveryPage } from "@/shared/discovery-search";
import type { PublicListSummary } from "@/shared/library";
import { apiContext } from "@/shared/router-context";

import { statNumber } from "../components/community-stats";
import { DiscoverySearch } from "../components/discovery-search";
import { DailyDiscovery, DiscoverySections, PublicCommandLink, RandomDiscovery } from "../components/discovery-ui";
import { PublicListCard } from "../components/library-ui";
import { MotionGroup } from "../components/motion-ui";
import { PageTitle, textLinkClass } from "../components/page-title";
import { PUBLIC_CHART_GRID_CLASS, PublicChartCard } from "../components/public-chart-card";
import { SiteNoticeList } from "../components/site-notice-list";
import { Skeleton } from "../components/ui/skeleton";
import { EmptyState } from "../components/ui-states";
import { CompassIcon, Grid2X2Icon, PlusIcon } from "../components/ui/icons";
import { getBrowserApi } from "../lib/browser";
import { canonicalLink, localeAlternates, openGraph, originFrom } from "../lib/seo";
import { siteApi } from "../queries/community-site";
import { statsApi } from "../queries/community-stats";
import { discoveryApi } from "../queries/discovery";
import { libraryApi } from "../queries/library";
import { publicChartsApi } from "../queries/public-charts";
import type { Route } from "./+types/home";

type HomeCatalogData =
  | { discovery: DiscoveryPage; publicCharts?: never; lists?: never }
  | { discovery: null; publicCharts: PublicChartsPageDto | null; lists: PublicListSummary[] | null };

const unavailableCatalog: HomeCatalogData = { discovery: null, publicCharts: null, lists: null };

function loadHome(api: ApiClient, navigationSignal: AbortSignal) {
  const signal = typeof AbortSignal.any === "function" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.any([navigationSignal, AbortSignal.timeout(4_500)])
    : navigationSignal;
  const discovery = discoveryApi(api).discover(signal).catch(() => null);
  const catalog = discovery.then(async (page): Promise<HomeCatalogData> => {
    if (page) return { discovery: page };
    if (signal.aborted) return unavailableCatalog;
    const [publicCharts, lists] = await Promise.all([
      publicChartsApi(api).list(undefined, 8, {}, signal).catch(() => null),
      libraryApi(api).publicLists({}, signal).catch(() => null),
    ]);
    return { discovery: null, publicCharts, lists: lists?.items ?? null };
  });
  const site = siteApi(api);
  return {
    catalog,
    daily: discovery.then(page => page?.daily ?? null),
    featured: site.featured(signal).catch(() => null),
    notices: site.notices(undefined, signal).catch(() => null),
    playHeat: statsApi(api).leaderboard({ days: "7", sort: "plays" }, signal).then(page => page.items).catch(() => null),
  };
}

// 账号区由语言布局提供。首页主体先返回搜索和入口，再独立渲染公开内容。
export function loader({ context, request }: Route.LoaderArgs) {
  return loadHome(context.get(apiContext), request.signal);
}

export function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadHome(getBrowserApi(), request.signal);
}

export function meta({ matches, location }: Route.MetaArgs) {
  const origin = originFrom(matches);
  const canonical = canonicalLink(origin, location.pathname);
  return [
    { title: m.home_title() },
    { name: "description", content: m.home_description() },
    canonical,
    ...localeAlternates(origin, location.pathname),
    ...openGraph({
      title: m.home_title(),
      description: m.home_description(),
      url: canonical.href,
      locale: getLocale(),
      siteName: m.site_name(),
    }),
  ];
}

function NoticeContent({ value }: { value: NoticePage<PublicNotice> | null }) {
  if (value === null) return <p role="status" className="community-public-unavailable">{m.site_notices_unavailable()}</p>;
  if (!value.items.length) return null;
  return <section aria-label={m.site_notices()}><SiteNoticeList items={value.items.slice(0, 1)} /></section>;
}

function PlayHeatEntries({ items }: { items: StatsRanking[] | null }) {
  if (items === null) return <p role="status" className="community-public-unavailable">{m.home_play_heat_unavailable()}</p>;
  if (!items.length) return <p role="status" className="text-base text-muted-foreground">{m.home_play_heat_empty()}</p>;
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari drops list semantics when list-style is none.
    <ol role="list" className="m-0 list-none divide-y divide-border border-y border-border p-0">
      {items.slice(0, 5).map((item, index) => (
        <li key={item.publicId} className="grid grid-cols-[2ch_minmax(0,1fr)_auto] items-center gap-x-3 text-base">
          <span className="community-ranking-position text-end"><span className="sr-only">{m.leaderboard_rank()} </span>{index + 1}</span>
          <Link className={`${textLinkClass} flex min-h-11 min-w-0 items-center [overflow-wrap:anywhere]`} to={localizeHref(`/charts/${item.publicId}`)}>{item.title}</Link>
          <span className="text-end font-medium tabular-nums">{m.home_play_heat_count({ count: statNumber(item.plays ?? 0) })}</span>
        </li>
      ))}
    </ol>
  );
}

function PlayHeat({ ranking }: { ranking: Promise<StatsRanking[] | null> }) {
  return <section className="community-catalog-section" aria-labelledby="home-play-heat-title">
    <header className="community-section-heading community-catalog-section-heading">
      <h2 id="home-play-heat-title" className="community-section-title">{m.home_play_heat_title()}</h2>
      <Link className="community-inline-action" to={localizeHref("/leaderboard?days=7&sort=plays")}>{m.discovery_more()}</Link>
    </header>
    <Suspense fallback={<div aria-busy="true"><Skeleton aria-hidden="true" className="h-12 w-full" /></div>}>
      <Await resolve={ranking} errorElement={<PlayHeatEntries items={null} />}>{items => <PlayHeatEntries items={items} />}</Await>
    </Suspense>
  </section>;
}

function ChartSection({ title, charts, unavailable }: {
  title: string; charts: PublicChartsPageDto["items"]; unavailable?: boolean;
}) {
  return (
    <section className="community-catalog-section">
      <header className="community-section-heading community-catalog-section-heading">
        <h2 className="community-section-title">{title}</h2>
        <Link className="community-inline-action" to={localizeHref("/charts")}>{m.discovery_more()}</Link>
      </header>
      {charts.length ? (
        <MotionGroup as="ul" className={PUBLIC_CHART_GRID_CLASS}>
          {charts.map(chart => <li key={chart.id}><PublicChartCard chart={chart} headingLevel={3} selectable={false} maxDifficulties={2} /></li>)}
        </MotionGroup>
      ) : unavailable ? <p role="status" className="community-public-unavailable">{m.public_charts_unavailable()}</p> : <EmptyState title={m.public_charts_empty()} />}
    </section>
  );
}

function CatalogContent({ value }: { value: HomeCatalogData }) {
  if (value.discovery) return <DiscoverySections value={value.discovery} home />;
  return (
    <>
      <ChartSection title={m.ui_latest_charts()} charts={value.publicCharts?.items ?? []} unavailable={value.publicCharts === null} />
      {value.lists?.length ? (
        <section className="space-y-4">
          <h2 className="community-section-title">{m.library_public_title()}</h2>
          <MotionGroup as="ul" className="grid gap-4 sm:grid-cols-2">
            {value.lists.slice(0, 4).map(list => <li key={list.publicId}><PublicListCard list={list} headingLevel={3} /></li>)}
          </MotionGroup>
        </section>
      ) : value.lists === null ? <p role="status" className="community-public-unavailable">{m.library_unavailable()}</p> : null}
    </>
  );
}

function FeaturedContent({ value }: { value: FeaturedState | null }) {
  if (value === null) return <p role="status" className="community-public-unavailable">{m.site_featured_unavailable()}</p>;
  if (!value.items.length) return null;
  return <ChartSection title={m.site_featured()} charts={value.items} />;
}

function CatalogPlaceholder() {
  return (
    <section className="community-catalog-section community-discovery-placeholder" aria-busy="true" aria-label={m.ui_latest_charts()}>
      <Skeleton className="h-6 w-28" />
      <div className={PUBLIC_CHART_GRID_CLASS} aria-hidden="true">
        <Skeleton className="aspect-square w-full rounded-lg" />
        <Skeleton className="aspect-square w-full rounded-lg" />
        <Skeleton className="aspect-square w-full rounded-lg" />
        <Skeleton className="aspect-square w-full rounded-lg" />
        <Skeleton className="aspect-square w-full rounded-lg" />
      </div>
    </section>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  return (
    <main className="community-catalog-page community-catalog-workspace community-discovery-page">
      <header className="community-catalog-masthead community-discovery-masthead">
        <div className="community-discovery-lead">
          <div className="community-catalog-heading">
            <PageTitle>{m.site_name()}</PageTitle>
          </div>
          <DiscoverySearch compact />
          <Toolbar aria-label={m.ui_group_explore()} className="community-public-commands community-discovery-commands">
            <PublicCommandLink to={localizeHref("/charts")} icon={<Grid2X2Icon aria-hidden="true" />}>{m.public_charts_browse()}</PublicCommandLink>
            <PublicCommandLink to={localizeHref("/discover")} icon={<CompassIcon />}>{m.discovery_title()}</PublicCommandLink>
            <RandomDiscovery command />
            <PublicCommandLink to={localizeHref("/me/charts/new")} icon={<PlusIcon aria-hidden="true" />}>{m.chart_new()}</PublicCommandLink>
          </Toolbar>
        </div>
        <Suspense fallback={<div className="community-discovery-daily" aria-hidden="true"><Skeleton className="h-24 w-full" /></div>}>
          <Await resolve={loaderData.daily} errorElement={<DailyDiscovery chart={null} />}>{chart => <DailyDiscovery chart={chart} />}</Await>
        </Suspense>
      </header>
      <Suspense fallback={null}>
        <Await resolve={loaderData.notices} errorElement={<NoticeContent value={null} />}>{value => <NoticeContent value={value} />}</Await>
      </Suspense>
      <PlayHeat ranking={loaderData.playHeat} />
      <Suspense fallback={<CatalogPlaceholder />}>
        <Await resolve={loaderData.catalog} errorElement={<CatalogContent value={unavailableCatalog} />}>{value => <CatalogContent value={value} />}</Await>
      </Suspense>
      <Suspense fallback={null}>
        <Await resolve={loaderData.featured} errorElement={<FeaturedContent value={null} />}>{value => <FeaturedContent value={value} />}</Await>
      </Suspense>
    </main>
  );
}

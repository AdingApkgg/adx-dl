import { Toolbar } from "@cloudflare/kumo";
import { Suspense } from 'react';
import {Await,data} from 'react-router';
import {m} from '@/paraglide/messages.js';
import type {DiscoveryCharts, DiscoveryExtras, SearchGroup} from '@/shared/discovery-search';
import {apiContext} from '@/shared/router-context';
import {PageTitle} from '../components/page-title';
import {DiscoverySearch} from '../components/discovery-search';
import {DailyDiscovery, DiscoveryChartSections, DiscoveryDirectoryCommands, DiscoveryExtraSections, RandomDiscovery} from '../components/discovery-ui';
import {PUBLIC_CHART_GRID_CLASS} from '../components/public-chart-card';
import {Skeleton} from '../components/ui/skeleton';
import {openDiscoveryStream} from '../queries/discovery';
import {ErrorCard} from '../components/error-card';
import {canonicalLink,localeAlternates,originFrom} from '../lib/seo';
import {publicHeaders} from './public-charts';
import type {Route} from './+types/discover';
export const headers=()=>publicHeaders;export const shouldRevalidate=()=>true;
export async function loader({context,request}:Route.LoaderArgs){
  // Wait for in-process response headers (including any session renewal), not for the catalog queries.
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(4500)]);
  return data(await openDiscoveryStream(context.get(apiContext),signal),{headers:publicHeaders});
}
const unavailable: SearchGroup = { status: 'unavailable', items: [], total: null, nextCursor: null };
const unavailableCharts: DiscoveryCharts = { collected: unavailable, updated: unavailable };
const unavailableExtras: DiscoveryExtras = { lists: unavailable, tags: { status: 'unavailable', items: [] }, daily: null };

function ChartPlaceholder() {
  return <section className="community-discovery-placeholder" aria-busy="true" aria-label={m.public_charts_title()}>
    <Skeleton className="mb-4 h-6 w-28" aria-hidden="true" />
    <div className={PUBLIC_CHART_GRID_CLASS} aria-hidden="true">
      {[0, 1, 2, 3].map(index => <Skeleton key={index} className="aspect-square w-full rounded-lg" />)}
    </div>
  </section>;
}

export function meta({matches,location}:Route.MetaArgs){const o=originFrom(matches);return [{title:`${m.discovery_title()} - ${m.site_name()}`},canonicalLink(o,location.pathname),...localeAlternates(o,location.pathname)];}
export default function Discover({ loaderData }: Route.ComponentProps) {
  return (
    <main className="community-catalog-page community-catalog-workspace community-discovery-page">
      <header className="community-catalog-masthead community-discovery-masthead">
        <div className="community-discovery-lead">
          <div className="community-catalog-heading">
            <PageTitle description={m.discovery_intro()}>{m.discovery_title()}</PageTitle>
            <a className="community-inline-action" href="/feed.xml">RSS</a>
          </div>
          <DiscoverySearch compact />
          <Toolbar aria-label={m.ui_group_explore()} className="community-public-commands community-discovery-commands">
            <RandomDiscovery command />
            <DiscoveryDirectoryCommands />
          </Toolbar>
        </div>
        <Suspense fallback={<div className="community-discovery-daily" aria-hidden="true"><Skeleton className="h-24 w-full" /></div>}>
          <Await resolve={loaderData.extras} errorElement={<DailyDiscovery chart={null} />}>
            {(value: DiscoveryExtras | null) => <DailyDiscovery chart={value?.daily ?? null} showHint selectable />}
          </Await>
        </Suspense>
      </header>
      <div className="community-discovery-sections">
        <Suspense fallback={<ChartPlaceholder />}>
          <Await resolve={loaderData.charts} errorElement={<DiscoveryChartSections value={unavailableCharts} />}>
            {(value: DiscoveryCharts | null) => <DiscoveryChartSections value={value ?? unavailableCharts} />}
          </Await>
        </Suspense>
        <Suspense fallback={null}>
          <Await resolve={loaderData.extras} errorElement={<DiscoveryExtraSections value={unavailableExtras} />}>
            {(value: DiscoveryExtras | null) => <DiscoveryExtraSections value={value ?? unavailableExtras} />}
          </Await>
        </Suspense>
      </div>
    </main>
  );
}
export function ErrorBoundary({error}:Route.ErrorBoundaryProps){return <ErrorCard error={error}/>;}

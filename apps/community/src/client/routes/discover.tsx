import { Toolbar } from "@fluentui/react-components";
import {data} from 'react-router';
import {m} from '@/paraglide/messages.js';
import {apiContext} from '@/shared/router-context';
import {PageTitle} from '../components/page-title';
import {DiscoverySearch} from '../components/discovery-search';
import {DailyDiscovery, DiscoveryDirectoryCommands, DiscoverySections, RandomDiscovery} from '../components/discovery-ui';
import {discoveryApi} from '../queries/discovery';
import {ErrorCard} from '../components/error-card';
import {canonicalLink,localeAlternates,originFrom} from '../lib/seo';
import {publicHeaders} from './public-charts';
import type {Route} from './+types/discover';
export const headers=()=>publicHeaders;export const shouldRevalidate=()=>true;
export async function loader({context}:Route.LoaderArgs){return data(await discoveryApi(context.get(apiContext)).discover(),{headers:publicHeaders});}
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
        <DailyDiscovery chart={loaderData.daily} showHint selectable />
      </header>
      <DiscoverySections value={loaderData} />
    </main>
  );
}
export function ErrorBoundary({error}:Route.ErrorBoundaryProps){return <ErrorCard error={error}/>;}

import { EmptyState } from "./ui-states";
import { MotionSurface, MotionGroup } from "./motion-ui";
import {SearchText} from "./search-text";
import { ShuffleIcon } from "@/client/components/ui/icons";
import {Button} from '@/client/components/ui/button';
import { ToolbarButton, type ToolbarButtonProps } from "@fluentui/react-components";
import {useState, type ReactNode} from 'react';
import {Link,useLinkClickHandler,useLocation,useNavigate} from 'react-router';
import {m} from '@/paraglide/messages.js';
import {localizeHref} from '@/paraglide/runtime.js';
import type {SearchGroup,SearchHit,SearchType,DiscoveryPage} from '@/shared/discovery-search';
import {PublicChartCard,PUBLIC_CHART_GRID_CLASS} from './public-chart-card';
import {FollowAuthor} from './follow-author';
import {ShareChartButton} from './share-chart-button';
import {reasonLabel} from './discovery-search';
import {discoveryApi} from '../queries/discovery';
import {getRenderApi} from '../lib/browser';

export function PublicCommandLink({ to, icon, children }: { to: string; icon: ToolbarButtonProps["icon"]; children: ReactNode }) {
  const onClick = useLinkClickHandler<HTMLAnchorElement>(to);
  return <ToolbarButton as="a" href={to} icon={icon} onClick={onClick}>{children}</ToolbarButton>;
}

export function typeLabel(type:SearchType){return ({charts:m.public_charts_title,authors:m.discovery_authors,lists:m.library_public_title,topics:m.site_forum})[type]();}
export function SearchHitCard({ hit, query = "", selectable = true, chartLayout = "grid" }: {
  hit: SearchHit; query?: string; selectable?: boolean; chartLayout?: "grid" | "list";
}) {
  const match = hit.reason ? { label: reasonLabel(hit.reason.kind, hit.type), text: hit.reason.label } : undefined;
  if (hit.chart) return <PublicChartCard chart={hit.chart} headingLevel={3} query={query} selectable={selectable} layout={chartLayout} match={match} />;
  return <MotionSurface as="article" hover className="community-search-hit h-full space-y-3 rounded-xl border bg-card p-4">
    <h3 className="break-words font-semibold">
      <Link className="underline underline-offset-4" to={localizeHref(hit.url)}><SearchText text={hit.title} query={query} /></Link>
    </h3>
    {hit.description ? <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground"><SearchText text={hit.description} query={query} /></p> : null}
    {match ? <p className="community-chart-card-match" title={match.text}>{match.label} · <SearchText text={match.text} query={query} /></p> : null}
    {hit.count !== undefined ? <p className="text-sm">{m.discovery_count({ count: String(hit.count) })}</p> : null}
    {hit.board ? <Link className="block text-sm underline" to={`${localizeHref("/forum")}?${new URLSearchParams({ board: hit.board.id })}`}>{m.discussion_board()}: {hit.board.name}</Link> : null}
    <div className="community-search-hit-actions">
      {hit.type === "authors" ? <FollowAuthor publicId={hit.publicId} /> : null}
      <ShareChartButton title={hit.title} publicId={hit.publicId} label={m.discovery_share_result()} resource={hit.type === "authors" ? "u" : hit.type === "topics" ? "forum" : "lists"} />
    </div>
  </MotionSurface>;
}

export function SearchGroupSection({ type, group, more, query = "", title, selectable = true, chartLayout = "grid" }: {
  type: SearchType; group: SearchGroup; more?: string; query?: string; title?: string; selectable?: boolean; chartLayout?: "grid" | "list";
}) {
  const heading = title ?? typeLabel(type);
  const grid = type === "charts" && chartLayout === "grid" ? PUBLIC_CHART_GRID_CLASS : "community-search-hit-grid grid gap-3 sm:grid-cols-2";
  return <section aria-label={heading} className="community-search-result-group space-y-4">
    <div className="community-search-group-heading flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="community-section-title">{heading}</h2>
        {group.total !== null ? <span className="text-sm text-muted-foreground">{m.discovery_count({ count: String(group.total) })}</span> : null}
      </div>
      {more ? <Link className="community-inline-action" to={more}>{m.discovery_more()}</Link> : null}
    </div>
    {group.status === "unavailable" ? <p role="status">{m.discovery_unavailable()}</p> : group.items.length ? (
      <MotionGroup as="ul" className={grid}>
        {group.items.map(hit => <li key={`${hit.type}/${hit.publicId}`}><SearchHitCard hit={hit} query={query} selectable={selectable} chartLayout={chartLayout} /></li>)}
      </MotionGroup>
    ) : <EmptyState title={m.discovery_empty()} description={query ? m.ui_search_empty_hint() : undefined} />}
  </section>;
}

export function SearchPagination({cursor}:{cursor:string|null}){const l=useLocation(),p=new URLSearchParams(l.search);p.delete('cursor');const first=p.toString();if(!cursor&&!new URLSearchParams(l.search).has('cursor'))return null;if(cursor)p.set('cursor',cursor);return <nav aria-label={m.public_charts_pagination()} className="community-toolbar">{new URLSearchParams(l.search).has('cursor')?<Button variant="outline" asChild><Link to={`${l.pathname}${first?`?${first}`:''}`}>{m.discovery_first_page()}</Link></Button>:null}{cursor?<Button variant="outline" asChild><Link to={`${l.pathname}?${p}`}>{m.chart_next()}</Link></Button>:null}</nav>;}
export function RandomDiscovery({ params, command = false }: { params?: URLSearchParams; command?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"failed" | "empty">();
  const navigate = useNavigate();
  async function choose() {
    setBusy(true);
    setStatus(undefined);
    try {
      const chart = await discoveryApi(getRenderApi()).random(params);
      if (chart) await navigate(localizeHref(`/charts/${chart.publicId}`));
      else setStatus("empty");
    } catch {
      setStatus("failed");
    } finally {
      setBusy(false);
    }
  }
  const buttonProps = { "aria-busy": busy, disabled: busy, onClick: () => void choose() };
  const label = busy ? m.ui_random_loading() : m.discovery_random();
  const icon = <ShuffleIcon aria-hidden="true" />;
  return <>
    {command ? <ToolbarButton {...buttonProps} icon={icon}>{label}</ToolbarButton>
      : <Button {...buttonProps} variant="outline" className="min-h-11">{icon}{label}</Button>}
    {status ? <p role="status" className="community-command-status">{status === "failed" ? m.discovery_unavailable() : m.discovery_random_empty()}</p> : null}
  </>;
}
export function DiscoverySections({value,home=false}:{value:DiscoveryPage;home?:boolean}){
 const trim=(g:SearchGroup)=>({...g,items:g.items.slice(0,8)});
 const directories=<nav aria-label={m.ui_group_explore()} className="community-toolbar"><Link className="community-primary-link" to={localizeHref('/authors')}>{m.discovery_authors()}</Link><Link className="community-primary-link" to={localizeHref('/tags')}>{m.discovery_tags()}</Link><Link className="community-primary-link" to={localizeHref('/lists')}>{m.library_public_title()}</Link>{!home?<a className="community-primary-link" href="/feed.xml">RSS</a>:null}</nav>;
 if(home)return <div className="community-home-sections"><SearchGroupSection type="charts" group={trim(value.updated)} title={m.ui_latest_charts()} more={localizeHref('/charts')} selectable={false}/>{value.lists.status==='unavailable'?<p role="status" className="text-sm text-muted-foreground">{m.library_unavailable()}</p>:value.lists.items.length?<SearchGroupSection type="lists" group={trim(value.lists)} more={localizeHref('/lists')}/>:null}<div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">{directories}</div></div>;
 return <div className="community-home-sections">{directories}{value.tags.status==='unavailable'||value.tags.items.length?<section className="space-y-3"><h2 className="text-xl font-semibold">{m.discovery_tags()}</h2>{value.tags.status==='unavailable'?<p role="status">{m.discovery_unavailable()}</p>:<ul className="flex flex-wrap gap-2">{value.tags.items.map(t=><li key={t.key}><Link className="inline-block min-h-11 rounded-full border bg-card px-3 py-2 text-sm" to={localizeHref(`/tags/${encodeURIComponent(t.key)}`)}>{t.label} ({t.count})</Link></li>)}</ul>}</section>:null}{value.daily?<section className="community-panel space-y-3"><div className="community-section-heading"><div><h2 className="text-xl font-semibold">{m.discovery_daily()}</h2><p className="mt-1 text-sm text-muted-foreground">{m.discovery_daily_hint()}</p></div>{home ? null : <RandomDiscovery/>}</div><div className="max-w-xs"><PublicChartCard chart={value.daily} headingLevel={3}/></div></section>:home ? null : <RandomDiscovery/>}<SearchGroupSection type="charts" group={trim(value.collected)} title={m.discovery_collected()} more={localizeHref('/charts?sort=collected')}/><SearchGroupSection type="charts" group={trim(value.updated)} title={m.public_charts_sort_updated()} more={localizeHref('/charts')}/><SearchGroupSection type="lists" group={trim(value.lists)} more={localizeHref('/lists')}/></div>;
}

import { EmptyState } from "./ui-states";
import { MotionSurface, MotionGroup } from "./motion-ui";
import {SearchText} from "./search-text";
import { ListIcon, ShuffleIcon, TagIcon, UsersIcon } from "@/client/components/ui/icons";
import {Button} from '@/client/components/ui/button';
import { Toolbar, type ToolbarLinkProps } from "@cloudflare/kumo";
import {useState, type ReactNode} from 'react';
import {Link,useLinkClickHandler,useLocation,useNavigate} from 'react-router';
import {m} from '@/paraglide/messages.js';
import {localizeHref} from '@/paraglide/runtime.js';
import type {SearchGroup,SearchHit,SearchType,DiscoveryCharts,DiscoveryExtras,DiscoveryPage} from '@/shared/discovery-search';
import {PublicChartCard,PUBLIC_CHART_GRID_CLASS} from './public-chart-card';
import {FollowAuthor} from './follow-author';
import {ShareChartButton} from './share-chart-button';
import {reasonLabel} from './discovery-search';
import {discoveryApi} from '../queries/discovery';
import {getRenderApi} from '../lib/browser';

export function PublicCommandLink({ to, icon, children }: { to: string; icon: ToolbarLinkProps["icon"]; children: ReactNode }) {
  const onClick = useLinkClickHandler<HTMLAnchorElement>(to);
  return <Toolbar.Link href={to} icon={icon} onClick={onClick}>{children}</Toolbar.Link>;
}

export function typeLabel(type:SearchType){return ({charts:m.public_charts_title,authors:m.discovery_authors,lists:m.library_public_title,topics:m.site_forum})[type]();}
export function SearchHitCard({ hit, query = "", selectable = true, chartLayout = "grid", chartDifficultyLimit }: {
  hit: SearchHit; query?: string; selectable?: boolean; chartLayout?: "grid" | "list"; chartDifficultyLimit?: number;
}) {
  const match = hit.reason ? { label: reasonLabel(hit.reason.kind, hit.type), text: hit.reason.label } : undefined;
  if (hit.chart) return <PublicChartCard chart={hit.chart} headingLevel={3} query={query} selectable={selectable} layout={chartLayout} match={match} maxDifficulties={chartDifficultyLimit} />;
  return <MotionSurface as="article" hover className="community-search-hit h-full space-y-3 rounded-md border bg-card px-4 py-3">
    <h3 className="break-words font-semibold">
      <Link className="underline underline-offset-4" to={localizeHref(hit.url)}><SearchText text={hit.title} query={query} /></Link>
    </h3>
    {hit.description ? <p className="whitespace-pre-wrap break-words text-base text-muted-foreground"><SearchText text={hit.description} query={query} /></p> : null}
    {match ? <p className="community-chart-card-match" title={match.text}>{match.label} · <SearchText text={match.text} query={query} /></p> : null}
    {hit.count !== undefined ? <p className="text-base">{m.discovery_count({ count: String(hit.count) })}</p> : null}
    {hit.board ? <Link className="block text-base underline" to={`${localizeHref("/forum")}?${new URLSearchParams({ board: hit.board.id })}`}>{m.discussion_board()}: {hit.board.name}</Link> : null}
    <div className="community-search-hit-actions">
      {hit.type === "authors" ? <FollowAuthor publicId={hit.publicId} /> : null}
      <ShareChartButton title={hit.title} publicId={hit.publicId} label={m.discovery_share_result()} resource={hit.type === "authors" ? "u" : hit.type === "topics" ? "forum" : "lists"} />
    </div>
  </MotionSurface>;
}

export function SearchGroupSection({ type, group, more, query = "", title, selectable = true, chartLayout = "grid", chartDifficultyLimit }: {
  type: SearchType; group: SearchGroup; more?: string; query?: string; title?: string; selectable?: boolean; chartLayout?: "grid" | "list"; chartDifficultyLimit?: number;
}) {
  const heading = title ?? typeLabel(type);
  const grid = type === "charts" && chartLayout === "grid" ? PUBLIC_CHART_GRID_CLASS : "community-search-hit-grid grid gap-3 sm:grid-cols-2";
  return <section aria-label={heading} className="community-search-result-group space-y-4">
    <div className="community-search-group-heading flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="community-section-title">{heading}</h2>
        {group.total !== null ? <span className="text-base text-muted-foreground">{m.discovery_count({ count: String(group.total) })}</span> : null}
      </div>
      {more ? <Link className="community-inline-action" to={more}>{m.discovery_more()}</Link> : null}
    </div>
    {group.status === "unavailable" ? <p role="status" className="community-public-unavailable">{m.discovery_unavailable()}</p> : group.items.length ? (
      <MotionGroup as="ul" className={grid}>
        {group.items.map(hit => <li key={`${hit.type}/${hit.publicId}`}><SearchHitCard hit={hit} query={query} selectable={selectable} chartLayout={chartLayout} chartDifficultyLimit={chartDifficultyLimit} /></li>)}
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
    {command ? <Toolbar.Button {...buttonProps} icon={icon}>{label}</Toolbar.Button>
      : <Button {...buttonProps} variant="outline" className="min-h-11">{icon}{label}</Button>}
    {status ? <p role="status" className={`community-command-status${status === "failed" ? " community-public-unavailable" : ""}`}>{status === "failed" ? m.discovery_unavailable() : m.discovery_random_empty()}</p> : null}
  </>;
}
export function DailyDiscovery({ chart, showHint = false, selectable = false }: {
  chart: DiscoveryPage["daily"]; showHint?: boolean; selectable?: boolean;
}) {
  if (!chart) return null;
  return (
    <section className="community-discovery-daily" aria-labelledby="community-discovery-daily">
      <div className="community-discovery-daily-heading">
        <h2 id="community-discovery-daily">{m.discovery_daily()}</h2>
        {showHint ? <p>{m.discovery_daily_hint()}</p> : null}
      </div>
      <PublicChartCard chart={chart} layout="feature" headingLevel={3} selectable={selectable} maxDifficulties={2} coverPriority />
    </section>
  );
}

function discoveryDirectories() {
  return [
    { to: "/authors", label: m.discovery_authors(), Icon: UsersIcon },
    { to: "/tags", label: m.discovery_tags(), Icon: TagIcon },
    { to: "/lists", label: m.library_public_title(), Icon: ListIcon },
  ];
}

export function DiscoveryDirectoryCommands() {
  return discoveryDirectories().map(({ to, label, Icon }) => (
    <PublicCommandLink key={to} to={localizeHref(to)} icon={<Icon aria-hidden="true" />}>{label}</PublicCommandLink>
  ));
}

function DiscoveryTags({ tags }: { tags: DiscoveryPage["tags"] }) {
  if (tags.status !== "unavailable" && !tags.items.length) return null;
  return (
    <section className="community-discovery-tags" aria-label={m.discovery_tags()}>
      <header className="community-search-group-heading">
        <h2 className="community-section-title">{m.discovery_tags()}</h2>
        <Link className="community-inline-action" to={localizeHref("/tags")}>{m.discovery_more()}</Link>
      </header>
      {tags.status === "unavailable" ? <p role="status" className="community-public-unavailable">{m.discovery_unavailable()}</p> : (
        <ul className="community-discovery-tag-list">
          {tags.items.map(tag => (
            <li key={tag.key}>
              <Link to={localizeHref(`/tags/${encodeURIComponent(tag.key)}`)}>
                <span>{tag.label}</span><span className="community-discovery-tag-count">({tag.count})</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const trimDiscoveryGroup = (group: SearchGroup) => ({ ...group, items: group.items.slice(0, 8) });

export function DiscoveryChartSections({ value, home = false }: { value: DiscoveryCharts; home?: boolean }) {
  return (
    <>
      {home ? null : (
        <SearchGroupSection type="charts" group={trimDiscoveryGroup(value.collected)} title={m.discovery_collected()}
          more={localizeHref("/charts?sort=collected")} chartDifficultyLimit={2} />
      )}
      <SearchGroupSection type="charts" group={trimDiscoveryGroup(value.updated)}
        title={home ? m.ui_latest_charts() : m.public_charts_sort_updated()}
        more={localizeHref("/charts")} selectable={!home} chartDifficultyLimit={2} />
    </>
  );
}

export function DiscoveryExtraSections({ value, home = false }: { value: DiscoveryExtras; home?: boolean }) {
  return (
    <>
      {home && value.lists.status === "unavailable" ? (
        <p role="status" className="community-public-unavailable">{m.library_unavailable()}</p>
      ) : !home || value.lists.items.length ? (
        <SearchGroupSection type="lists" group={trimDiscoveryGroup(value.lists)} more={localizeHref("/lists")} />
      ) : null}
      {home ? (
        <nav aria-label={m.ui_group_explore()} className="community-discovery-directory-links">
          {discoveryDirectories().map(({ to, label }) => (
            <Link key={to} className="community-inline-action" to={localizeHref(to)}>{label}</Link>
          ))}
        </nav>
      ) : <DiscoveryTags tags={value.tags} />}
    </>
  );
}

export function DiscoverySections({ value, home = false }: { value: DiscoveryPage; home?: boolean }) {
  return (
    <div className="community-discovery-sections">
      <DiscoveryChartSections value={value} home={home} />
      <DiscoveryExtraSections value={value} home={home} />
    </div>
  );
}

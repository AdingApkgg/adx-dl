import type { SearchFacets } from "@/shared/discovery-search";
import { Select, Checkbox } from "@/client/components/ui/form-controls";
import { EmptyState } from "./ui-states";
import { MotionGroup } from "./motion-ui";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Textarea, Toolbar } from "@cloudflare/kumo";
import { Suspense, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { localizeHref } from "@/paraglide/runtime.js";
import { Await, Link, useLocation, useNavigate } from "react-router";
import { m } from "@/paraglide/messages.js";
import type { PublicChartsPageDto } from "@/shared/charts";
import { publicChartFiltersFromParams, publicChartSearchParams, type PublicChartFilters } from "@/shared/public-chart-search";
import { publicListReturnState, samePublicListScope } from "../lib/public-chart-navigation";
import { ChevronDownIcon, Grid2X2Icon, ListIcon, PlusIcon, SearchIcon, XIcon } from "@/client/components/ui/icons";
import { useSearchFocus } from "../lib/search-focus";
import { PUBLIC_CHART_GRID_CLASS, PublicChartCard, type PublicChartMatch, publicDifficultyName } from "./public-chart-card";

function facetHints(
  facets: SearchFacets | Promise<SearchFacets | null> | null | undefined,
  render: (facets: SearchFacets) => ReactNode,
) {
  if (!facets) return null;
  return <Suspense fallback={null}><Await resolve={facets} errorElement={null}>
    {(value: SearchFacets | null) => value ? render(value) : null}
  </Await></Suspense>;
}

export function PublicChartSearchForm({ filters, base, facets, lockedAuthor = false, filtersOnly = false }: { filters: PublicChartFilters; base: string; facets?: SearchFacets | Promise<SearchFacets | null> | null; lockedAuthor?: boolean; filtersOnly?: boolean }) {
  const navigate=useNavigate(),id=useId(),[error,setError]=useState(false);
  const visibleFilters=lockedAuthor?{...filters,author:undefined}:filters;
  const query=publicChartSearchParams(visibleFilters).toString(),search=/\/search$/.test(base);
  const defaultFilters: PublicChartFilters = { q: filtersOnly ? filters.q : "", sort: filtersOnly ? "relevance" : "updated" };
  const view = new URLSearchParams(useLocation().search).get("view");
  const explicitView = view === "grid" || view === "list" ? view : null;
  const input = useSearchFocus(!filtersOnly && !search && /\/charts$/.test(base));
  function href(f:PublicChartFilters){const p=publicChartSearchParams(lockedAuthor?{...f,author:undefined}:f);if(search){p.set("type","charts");p.set("sort",f.sort);}if(explicitView)p.set("view",explicitView);return base+(p.size?`?${p}`:"");}
  function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const p=new URLSearchParams();for(const [k,v] of new FormData(event.currentTarget))if(typeof v==="string"&&v)p.append(k,v);
    try{publicChartFiltersFromParams(p);setError(false);void navigate(base+(p.size?`?${p}`:""));}catch{setError(true);}}
  const tags=filters.tags??(filters.tag?[filters.tag]:[]),levels=filters.levels??[];
  const initialTags=tags.join("\n"),initialLevels=levels.join("\n");
  const [tagLines,setTagLines]=useState(initialTags),[levelLines,setLevelLines]=useState(initialLevels);
  useEffect(()=>{setTagLines(initialTags);setLevelLines(initialLevels);},[initialTags,initialLevels]);
  const append=(old:string,value:string,max:number)=>{const rows=old.split("\n").map(v=>v.trim()).filter(Boolean);return rows.includes(value)||rows.length>=max?old:[...rows,value].join("\n");};
  const chip=(label:string,next:PublicChartFilters)=><Link key={label} className="community-catalog-filter-chip" aria-label={m.ui_remove_filter({filter:label})} title={m.ui_remove_filter({filter:label})} to={href(next)}>{label} <XIcon aria-hidden="true" size={14} className="shrink-0" /></Link>;
  return <form key={query} method="get" action={base} onSubmit={submit} role={filtersOnly ? undefined : "search"}
    aria-label={filtersOnly ? m.discovery_advanced() : m.public_charts_search()}
    className={`community-filter community-catalog-filter${filtersOnly ? " community-catalog-filter-only" : ""}`}>
    {explicitView ? <input type="hidden" name="view" value={explicitView}/> : null}
    {filtersOnly ? <input type="hidden" name="q" value={filters.q}/> : null}
    {search?<input type="hidden" name="type" value="charts"/>:null}
    <div className="community-catalog-quick-filters">
      {filtersOnly ? null : <div className="community-catalog-search-field">
        <div className="community-catalog-search-input">
          <SearchIcon aria-hidden="true" />
          <Input ref={input} data-community-search="" name="q" type="search" defaultValue={filters.q}
            maxLength={240} aria-label={m.public_charts_search()} placeholder={m.discovery_search_hint()} />
        </div>
        <Button type="submit" className="min-h-11">{m.public_charts_search()}</Button>
      </div>}
      <label className="community-catalog-choice">{m.chart_difficulties()}
        <Select name="difficulty" defaultValue={filters.difficulty??""}><option value="">{m.public_charts_all_difficulties()}</option>
          {([1,2,3,4,5,6,7] as const).map(d=><option key={d} value={d}>{publicDifficultyName(d)}</option>)}</Select>
      </label>
      <label className="community-catalog-choice">{m.public_charts_sort()}
        <Select name="sort" defaultValue={filters.sort}><option value="relevance">{m.discovery_relevance()}</option>
          <option value="collected">{m.discovery_collected()}</option><option value="updated">{m.public_charts_sort_updated()}</option>
          <option value="published">{m.public_charts_sort_published()}</option><option value="title">{m.discovery_name_sort()}</option>
        </Select>
      </label>
    </div>
    <details className="community-catalog-advanced" open={!!(tags.length||levels.length||filters.designer||filters.minSeconds!==undefined||filters.maxSeconds!==undefined||filters.preview)}>
      <summary>{m.discovery_advanced()}<ChevronDownIcon aria-hidden="true" /></summary>
      <div className="grid gap-4 pt-2 sm:grid-cols-2">
      <label className="space-y-1 text-base">{m.chart_metadata_tags()}<Textarea name="tagLines" rows={3} maxLength={2048} value={tagLines} onChange={event => setTagLines(event.currentTarget.value)}/><span className="block text-base text-muted-foreground">{m.discovery_tag_hint()}</span>{facetHints(facets, value => value.tags.length ? <span className="flex flex-wrap gap-1">{value.tags.map(t => <Button type="button" variant="outline" size="sm" key={t.key} onClick={() => setTagLines(v => append(v, t.key, 5))}><PlusIcon aria-hidden="true" size={14} />{t.label} ({t.count})</Button>)}</span> : null)}</label>
      <label className="space-y-1 text-base">{m.discovery_levels()}<Textarea name="levelLines" rows={3} maxLength={2048} value={levelLines} onChange={event => setLevelLines(event.currentTarget.value)}/><span className="block text-base text-muted-foreground">{m.discovery_levels_hint()}</span>{facetHints(facets, value => value.levels.length ? <span className="flex flex-wrap gap-1">{value.levels.map(t => <Button type="button" variant="outline" size="sm" key={t.value} onClick={() => setLevelLines(v => append(v, t.value, 8))}><PlusIcon aria-hidden="true" size={14} />{t.value} ({t.count})</Button>)}</span> : null)}</label>
      {!lockedAuthor?<label className="space-y-1 text-base">{m.discovery_reason_publisher()}<Input name="author" inputMode="numeric" pattern="[1-9][0-9]*" maxLength={19} defaultValue={filters.author??""}/></label>:null}
      <label className="space-y-1 text-base">{m.discovery_reason_designer()}<Input name="designer" maxLength={240} defaultValue={filters.designer??""} list={id}/><datalist id={id}>{facetHints(facets, value => value.designers.map(t => <option key={t.value} value={t.value}>{t.count}</option>))}</datalist></label>
      <div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-base">{m.discovery_min_seconds()}<Input name="minSeconds" type="number" min={0} max={3600} step={1} defaultValue={filters.minSeconds??""}/></label><label className="space-y-1 text-base">{m.discovery_max_seconds()}<Input name="maxSeconds" type="number" min={0} max={3600} step={1} defaultValue={filters.maxSeconds??""}/></label></div>
      <label className="flex min-h-11 items-center gap-2 text-base"><Checkbox name="preview" value="1" defaultChecked={filters.preview}/>{m.discovery_preview_only()}</label>
    </div><p className="pt-3 text-base text-muted-foreground">{m.discovery_same_slot()}</p></details>
    {filtersOnly ? <Button type="submit" variant="outline" className="community-catalog-refine">{m.dash_users_apply()}</Button> : null}
    <div className="community-catalog-filter-actions">{tags.map(t=>chip(t,{...filters,tag:undefined,tags:tags.filter(v=>v!==t)}))}{levels.map(t=>chip(t,{...filters,levels:levels.filter(v=>v!==t)}))}{filters.designer?chip(filters.designer,{...filters,designer:undefined}):null}{filters.difficulty?chip(publicDifficultyName(filters.difficulty),{...filters,difficulty:undefined}):null}{!lockedAuthor&&filters.author?chip(`${m.discovery_reason_publisher()} #${filters.author}`,{...filters,author:undefined}):null}{filters.minSeconds!==undefined?chip(`${m.discovery_min_seconds()} ${filters.minSeconds}`,{...filters,minSeconds:undefined}):null}{filters.maxSeconds!==undefined?chip(`${m.discovery_max_seconds()} ${filters.maxSeconds}`,{...filters,maxSeconds:undefined}):null}{filters.preview?chip(m.discovery_preview_only(),{...filters,preview:undefined}):null}{query!==publicChartSearchParams(defaultFilters).toString()?<Button asChild variant="ghost"><Link to={href(defaultFilters)}>{m.public_charts_clear()}</Link></Button>:null}</div>
    {error?<p role="alert" className="text-base text-destructive">{m.discovery_filters_invalid()}</p>:null}
  </form>;
}

export function PublicChartBrowser({ page, filters, base, headingLevel = 2, matches }: {
  page: PublicChartsPageDto; filters: PublicChartFilters; base: string; headingLevel?: 2 | 3; matches?: ReadonlyMap<string, PublicChartMatch>;
}) {
  const location = useLocation(),navigate=useNavigate();
  const [preferred,setPreferred]=useState<"grid" | "list">("grid");
  useEffect(()=>{try{const p=localStorage.getItem("adxc-public-view");if(p==="list")setPreferred(p);}catch{}},[]);
  const viewParam=new URLSearchParams(location.search).get("view"),view=viewParam==="list"||viewParam==="grid"?viewParam:preferred;
  function changeView(value:"grid" | "list"){setPreferred(value);try{localStorage.setItem("adxc-public-view",value);}catch{}const p=new URLSearchParams(location.search);p.set("view",value);void navigate(`${location.pathname}?${p}`);}
  const current = `${location.pathname}${location.search}`;
  const origin = publicListReturnState(location.state);
  const candidates: unknown[] = Array.isArray(location.state?.publicChartCursors) ? location.state.publicChartCursors.slice(-100) : [];
  const cursors = candidates.filter(href => samePublicListScope(href, current));
  const params = publicChartSearchParams(filters);
  // An author page scopes queries server-side; its identity is already in the pathname.
  if (/\/u\//.test(base)) params.delete("author");
  if (/\/search$/.test(base)) {
    params.set("type", "charts");
    params.set("sort", filters.sort);
  }
  if(viewParam)params.set("view",view);
  const query = params.toString(), first = base + (query ? `?${query}` : "");
  const nextParams = new URLSearchParams(params);
  if (page.nextCursor) nextParams.set("cursor", page.nextCursor);
  const hasCursor = new URLSearchParams(location.search).has("cursor");
  const filtered = Boolean(filters.q || filters.author || filters.tag || filters.tags?.length || filters.levels?.length || filters.difficulty || filters.designer || filters.minSeconds !== undefined || filters.maxSeconds !== undefined || filters.preview || filters.sort !== "updated");
  return <div className="community-catalog-results">
    <div className="community-catalog-results-bar">
      {page.total!==undefined&&page.total!==null?<p className="text-base font-medium text-muted-foreground">{m.discovery_count({count:String(page.total)})}</p>:null}
      <Toolbar aria-label={m.ui_view_mode()} className="community-catalog-view-switch">
        <Toolbar.Button aria-pressed={view==="grid"} icon={<Grid2X2Icon aria-hidden="true" />} onClick={()=>changeView("grid")}>{m.discovery_view_grid()}</Toolbar.Button>
        <Toolbar.Button aria-pressed={view==="list"} icon={<ListIcon aria-hidden="true" />} onClick={()=>changeView("list")}>{m.discovery_view_list()}</Toolbar.Button>
      </Toolbar>
    </div>
    {page.items.length ? <MotionGroup as="ul" className={view==="list"?"community-chart-list":PUBLIC_CHART_GRID_CLASS}>
      {page.items.map(chart => <li key={chart.id}><PublicChartCard chart={chart} layout={view} headingLevel={headingLevel} query={filters.q} match={matches?.get(chart.publicId)}
        maxDifficulties={view === "grid" && (/\/charts$/.test(base) || /\/search$/.test(base)) ? 2 : undefined} selectedDifficulty={filters.difficulty} /></li>)}
    </MotionGroup>
      : <EmptyState title={filtered ? m.public_charts_no_results() : m.public_charts_empty()} description={filtered ? m.ui_search_empty_hint() : m.ui_public_empty_hint()}><Link className="community-inline-action" to={filtered ? base+(/\/search$/.test(base)?"?type=charts":"") : localizeHref("/discover")}>{filtered ? m.public_charts_clear() : m.discovery_title()}</Link></EmptyState>}
    {hasCursor || page.nextCursor ? <nav aria-label={m.public_charts_pagination()} className="community-catalog-pagination">
      {hasCursor ? <Button asChild variant="outline" className="min-h-11"><Link to={cursors.at(-1) ?? first} state={{ ...origin, publicChartCursors: cursors.slice(0, -1) }}>{m.chart_previous()}</Link></Button> : null}
      {page.nextCursor ? <Button asChild variant="outline" className="min-h-11"><Link to={`${base}?${nextParams}`} state={{ ...origin, publicChartCursors: [...cursors, current] }}>{m.chart_next()}</Link></Button> : null}
    </nav> : null}
  </div>;
}

import { Select } from "@/client/components/ui/form-controls";
import { Button } from "@/client/components/ui/button";
import { data, Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { apiContext } from "@/shared/router-context";
import { parseDiscoveryInput, SEARCH_TYPES, type SearchGroup, type SearchKind } from "@/shared/discovery-search";
import { ApiError } from "@/shared/api-client";
import { publicChartSearchParams } from "@/shared/public-chart-search";
import { DiscoverySearch, reasonLabel } from "../components/discovery-search";
import { SearchGroupSection, SearchPagination, RandomDiscovery, typeLabel } from "../components/discovery-ui";
import { PublicChartBrowser, PublicChartSearchForm } from "../components/public-chart-browser";
import type { PublicChartMatch } from "../components/public-chart-card";
import { ShareChartButton } from "../components/share-chart-button";
import { EmptyState } from "../components/ui-states";
import { ErrorCard } from "../components/error-card";
import { PageTitle } from "../components/page-title";
import { discoveryApi } from "../queries/discovery";
import { canonicalLink, localeAlternates, originFrom } from "../lib/seo";
import { publicHeaders } from "./public-charts";
import type { Route } from "./+types/search";

export const headers = () => publicHeaders;
export const shouldRevalidate = () => true;

export async function loader({ context, url }: Route.LoaderArgs) {
  try {
    parseDiscoveryInput(url.searchParams);
    return data(await discoveryApi(context.get(apiContext)).search(url.searchParams), { headers: publicHeaders });
  } catch (error) {
    throw data(null, { status: error instanceof RangeError ? 400 : error instanceof ApiError ? error.status : 503, headers: publicHeaders });
  }
}

export function meta({ matches, location }: Route.MetaArgs) {
  const origin = originFrom(matches);
  return [{ title: `${m.discovery_search_label()} - ${m.site_name()}` }, { name: "robots", content: "noindex,follow" },
    canonicalLink(origin, location.pathname), ...localeAlternates(origin, location.pathname)];
}

function chartResults(group: SearchGroup) {
  const matches = new Map<string, PublicChartMatch>();
  const items = group.items.flatMap(hit => {
    if (!hit.chart) return [];
    if (hit.reason) matches.set(hit.chart.publicId, { label: reasonLabel(hit.reason.kind, hit.type), text: hit.reason.label });
    return [hit.chart];
  });
  return { matches, page: { items, nextCursor: group.nextCursor, total: group.total } };
}

export default function Search({ loaderData: result }: Route.ComponentProps) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const input = parseDiscoveryInput(params);
  const base = localizeHref("/search");
  const share = publicChartSearchParams(input.filters);
  if (params.has("sort")) share.set("sort", input.filters.sort);
  if (result.type !== "all") share.set("type", result.type);
  const searchParams = new URLSearchParams(share);
  const view = params.get("view");
  if (view === "grid" || view === "list") searchParams.set("view", view);

  const group = result.type === "all" ? null : result.groups[result.type];
  const typesWithResults = SEARCH_TYPES.filter(type => {
    const group = result.groups[type];
    return group.status === "unavailable" || group.items.length > 0;
  });
  function categoryHref(type: SearchKind) {
    const category = new URLSearchParams({ q: result.query });
    if (type !== "all") category.set("type", type);
    return `${base}?${category}`;
  }
  const charts = result.type === "charts" ? chartResults(result.groups.charts) : null;

  return <main className="community-catalog-page community-catalog-workspace community-search-page">
    <header className="community-catalog-masthead">
      <div className="community-catalog-heading">
        <PageTitle description={m.discovery_public_info()}>{m.discovery_search_label()}</PageTitle>
        <ShareChartButton title={m.discovery_search_label()} label={m.discovery_share_search()} resource="search" publicId="" searchParams={share.toString()} quiet />
      </div>
      <DiscoverySearch initialQuery={result.query} compact searchParams={searchParams} />
      <nav aria-label={m.discovery_search_label()} className="community-search-categories">
        {(["all", ...SEARCH_TYPES] as const).map(type => (
          <Link key={type} aria-current={result.type === type ? "page" : undefined} to={categoryHref(type)}>
            {type === "all" ? m.discovery_all() : typeLabel(type)}
          </Link>
        ))}
      </nav>
    </header>

    {result.type === "all" ? (
      <div className="community-search-results">
        {typesWithResults.some(type => result.groups[type].status === "unavailable") ? <p role="status" className="community-public-unavailable">{m.discovery_partial()}</p> : null}
        {typesWithResults.length ? typesWithResults.map(type => {
          const group = result.groups[type];
          const next = new URLSearchParams(share);
          next.set("type", type);
          next.delete("sort");
          const hasMore = Boolean(group.nextCursor || (group.total !== null && group.total > group.items.length));
          return <SearchGroupSection key={type} query={result.query} type={type} group={group} chartLayout="list"
            more={hasMore ? `${base}?${next}` : undefined} />;
        }) : <EmptyState title={m.discovery_empty()} description={result.query ? m.ui_search_empty_hint() : undefined} />}
      </div>
    ) : result.type === "charts" && charts ? (
      <>
        <PublicChartSearchForm filtersOnly filters={input.filters} base={base} facets={result.facets} />
        {group?.status === "unavailable" ? <p role="status" className="community-public-unavailable">{m.discovery_unavailable()}</p> :
          <PublicChartBrowser base={base} filters={input.filters} page={charts.page} matches={charts.matches} />}
      </>
    ) : group ? (
      <div className="community-search-results">
        <form method="get" action={base} className="community-search-order">
          <input type="hidden" name="q" value={result.query} />
          <input type="hidden" name="type" value={result.type} />
          <label className="community-catalog-choice">{m.public_charts_sort()}
            <Select name="sort" defaultValue={input.filters.sort}>
              <option value="relevance">{m.discovery_relevance()}</option>
              <option value="published">{m.public_charts_sort_published()}</option>
            </Select>
          </label>
          <Button type="submit" variant="outline" className="min-h-11">{m.dash_users_apply()}</Button>
        </form>
        <SearchGroupSection query={result.query} type={result.type} group={group} />
        <SearchPagination cursor={group.nextCursor} />
      </div>
    ) : null}

    {group?.total === 0 ? <div className="community-toolbar">
      <Link className="community-inline-action" to={localizeHref("/tags")}>{m.discovery_tags()}</Link>
      <Link className="community-inline-action" to={localizeHref("/authors")}>{m.discovery_authors()}</Link>
      <RandomDiscovery params={publicChartSearchParams(input.filters)} />
    </div> : null}
  </main>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ErrorCard error={error} />;
}

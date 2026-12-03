import { type ApiClient, okJson } from "@/shared/api-client";
import type { ChartAssetRole, PublicChartDto, PublicChartsPageDto } from "@/shared/charts";
import {publicChartFiltersFromParams, publicChartSearchParams, type PublicChartFilters} from "@/shared/public-chart-search";
import type { SearchFacets } from "@/shared/discovery-search";
import type { PublicChartSearchInput } from "@/shared/public-chart-search";

export function publicChartsApi(api: ApiClient) {
  const routes = api.api.v1.charts;
  return {
    list: async (cursor?: string, limit?: number, filters: PublicChartSearchInput | PublicChartFilters = {}, signal?: AbortSignal): Promise<PublicChartsPageDto> =>
      okJson(await routes.$get({ query: { ...(typeof filters.difficulty === "number" || Array.isArray(filters.tags) || Array.isArray(filters.levels) || typeof filters.preview === "boolean" || typeof filters.minSeconds === "number" || typeof filters.maxSeconds === "number" ? Object.fromEntries(publicChartSearchParams(filters as PublicChartFilters)) : filters as PublicChartSearchInput), ...(cursor ? { cursor } : {}), ...(limit !== undefined ? { limit: String(limit) } : {}) } }, { init: { cache: "no-store", signal } })),
    facets: async (filters: PublicChartFilters, signal?: AbortSignal): Promise<SearchFacets | null> =>
      okJson(await routes.facets.$get({ query: Object.fromEntries(publicChartSearchParams(filters)) }, { init: { cache: "no-store", signal } })),
    tags: async (q = ""): Promise<{ key: string; label: string; count: number }[]> =>
      okJson(await routes.tags.$get({ query: { q } }, { init: { cache: "no-store" } })),
    related: async (id: string, signal?: AbortSignal): Promise<PublicChartDto[]> =>
      okJson(await routes[":id"].related.$get({ param: { id } }, { init: { cache: "no-store", signal } })),
    get: async (id: string, signal?: AbortSignal): Promise<PublicChartDto> =>
      okJson(await routes[":id"].$get({ param: { id } }, { init: { cache: "no-store", signal } })),
  };
}
export function publicChartAssetUrl(id: string, versionId: string, role: ChartAssetRole): string {
  return `/api/v1/charts/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/assets/${role}`;
}
export function publicChartDownloadUrl(id: string): string {
  return `/api/v1/charts/${encodeURIComponent(id)}/download`;
}

export async function readPublicCatalog(api: ApiClient, url: URL, signal: AbortSignal) {
  const filters = publicChartFiltersFromParams(url.searchParams);
  const charts = publicChartsApi(api);
  const listing = charts.list(url.searchParams.get("cursor") ?? undefined, 20, filters, signal);
  const facets = charts.facets(filters, signal).catch(() => null);
  return { ...await listing, facets };
}

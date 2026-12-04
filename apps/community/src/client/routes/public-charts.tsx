import { data, Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { publicChartFiltersFromParams } from "@/shared/public-chart-search";
import { ApiError } from "@/shared/api-client";
import { apiContext } from "@/shared/router-context";
import { PublicChartBrowser, PublicChartSearchForm } from "../components/public-chart-browser";
export { PublicChartCard, PublicCover } from "../components/public-chart-card";
import { ErrorCard } from "../components/error-card";
import { PageTitle } from "../components/page-title";
import { canonicalLink, localeAlternates, originFrom } from "../lib/seo";
import { readPublicCatalog } from "../queries/public-charts";
import { takePublicNavigation } from "../lib/public-prefetch";
import type { Route } from "./+types/public-charts";

export const publicHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
export function headers() { return publicHeaders; }
export function shouldRevalidate() { return true; }
export async function loader({ context, url, request }: Route.LoaderArgs) {
  try {
    return data(await readPublicCatalog(context.get(apiContext), url, request.signal), { headers: publicHeaders });
  } catch (error) {
    throw data(null, { status: error instanceof RangeError ? 400 : error instanceof ApiError && error.status < 500 ? error.status : 503, headers: publicHeaders });
  }
}
export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
  const page = await takePublicNavigation("catalog", request);
  request.signal.throwIfAborted();
  return page ?? serverLoader();
}
export function meta({ loaderData, matches, location }: Route.MetaArgs) {
  const origin = originFrom(matches);
  return [{ title: `${m.public_charts_title()} - ${m.site_name()}` },
    { name: "description", content: m.public_charts_description() },
    ...(!loaderData || location.search ? [{ name: "robots", content: "noindex,follow" }] : []),
    canonicalLink(origin, location.pathname), ...localeAlternates(origin, location.pathname)];
}
export default function PublicCharts({ loaderData }: Route.ComponentProps) {
  const location = useLocation();
  const filters = publicChartFiltersFromParams(new URLSearchParams(location.search));
  const base = localizeHref("/charts");
  const { facets, ...page } = loaderData;
  return <main className="community-catalog-page community-catalog-workspace">
    <header className="community-catalog-masthead">
      <div className="community-catalog-heading">
        <PageTitle description={m.public_charts_description()}>{m.public_charts_title()}</PageTitle>
        <Link className="community-inline-action" to={localizeHref("/me/charts")}>{m.charts_title()}</Link>
      </div>
      <PublicChartSearchForm filters={filters} base={base} facets={facets} />
    </header>
    <PublicChartBrowser page={page} filters={filters} base={base} />
  </main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <ErrorCard error={error} />; }

import { LocalTime } from "../components/local-time";
import { MotionGroup } from "../components/motion-ui";
import {discoveryApi} from "../queries/discovery";
import {parsePreviewShare,previewShareParams,type PreviewShare} from "@/shared/discovery-search";
import {PublicListCard} from "../components/library-ui";
import { ChartDownloadAction } from "../components/chart-download-action";
import { FollowAuthor } from "../components/follow-author";
import {ChartDiscussion} from "../components/chart-discussion";
import { useDiscussionUser } from "../components/discussion-ui";
import { ChevronRightIcon, MessageSquareIcon, PlayCircleIcon } from "@/client/components/ui/icons";
import { ChartEngagement } from "../components/community-stats";
import { ChartCommunityActions } from "../components/chart-community-actions";
import { ShareChartButton } from "../components/share-chart-button";
import { Toolbar } from "@cloudflare/kumo";
import { Button } from "../components/ui/button";
import { Suspense, type ReactNode } from "react";
import { Await, data, Link, redirect, useLocation } from "react-router";
import { publicListBackState, publicListReturnState } from "../lib/public-chart-navigation";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import type { PublicChartDto } from "@/shared/charts";
import { ApiError, type ApiClient } from "@/shared/api-client";
import { apiContext } from "@/shared/router-context";
import { Avatar } from "../components/avatar";
import { ChartSummary } from "../components/chart-summary";
import { ErrorCard } from "../components/error-card";
import { PageTitle, textLinkClass } from "../components/page-title";
import { PrivateChartPreview } from "../components/private-chart-preview";
import { Skeleton } from "../components/ui/skeleton";
import { canonicalLink, localeAlternates, openGraph, originFrom } from "../lib/seo";
import { publicChartAssetUrl, publicChartsApi } from "../queries/public-charts";
import { getBrowserApi } from "../lib/browser";
import { takePublicNavigation } from "../lib/public-prefetch";
import { PUBLIC_CHART_GRID_CLASS, PublicChartCard, PublicChartTags, PublicCover } from "../components/public-chart-card";
import { publicHeaders } from "./public-charts";
import type { Route } from "./+types/public-chart-detail";
export function headers() { return publicHeaders; }
export function shouldRevalidate() { return true; }
export async function loader({ context, params, request }: Route.LoaderArgs) {
  return loadDetail(context.get(apiContext), params.id, request);
}

export function clientLoader({ params, request, serverLoader }: Route.ClientLoaderArgs) {
  const prefetchedRelated = takePublicNavigation("related", request);
  return prefetchedRelated ? loadDetail(getBrowserApi(), params.id, request, prefetchedRelated) : serverLoader();
}

async function loadDetail(api: ApiClient, id: string, request: Request, prefetchedRelated?: Promise<PublicChartDto[] | undefined>) {
  const charts = publicChartsApi(api);
  let chart: PublicChartDto;
  try { chart = await charts.get(id, request.signal); }
  catch (error) {
    throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: publicHeaders });
  }
  // Authorize first on every visit. A cached permanent redirect must not outlive withdrawal.
  if (id !== chart.publicId) {
    const target = new URL(request.url);
    target.pathname = target.pathname.replace(/\/charts\/[^/]+\/?$/i, `/charts/${chart.publicId}`);
    return redirect(target.pathname + target.search, { status: 302, headers: publicHeaders });
  }
  const { signal } = request;
  signal.throwIfAborted();
  let share:PreviewShare|null=null,shareInvalid=false;
  try{share=parsePreviewShare(new URL(request.url).searchParams);if(share&&!chart.summary.difficulties.some(d=>d.difficulty===share!.difficulty&&d.previewSupported)){share=null;shareInvalid=true;}}catch{shareInvalid=true;}
  const readRelated = () => charts.related(chart.publicId, signal).catch(() => null);
  const related = prefetchedRelated ? prefetchedRelated.then(items => items ?? readRelated()) : readRelated();
  const other = chart.author?.publicId
    ? charts.list(undefined, 7, { author: chart.author.publicId }, signal)
      .then(page => page.items.filter(item => item.publicId !== chart.publicId).slice(0, 6))
      .catch(() => null)
    : Promise.resolve([]);
  const lists = discoveryApi(api).lists(chart.publicId, signal).catch(() => null);
  return data({ ...chart, related,other,lists,share,shareInvalid }, { headers: publicHeaders });
}

function DeferredRecommendation<T>({ items, title, id, children }: {
  items: Promise<T[] | null>;
  title: string;
  id?: string;
  children: (items: T[] | null) => ReactNode;
}) {
  const pending = <section id={id} aria-label={title} aria-busy="true" className="community-catalog-section">
    <h2 className="community-section-title">{title}</h2>
    <Skeleton className="h-12 w-full" />
  </section>;
  return <Suspense fallback={pending}>
    <Await resolve={items} errorElement={children(null)}>{children}</Await>
  </Suspense>;
}

export function meta({ loaderData: chart, matches, location }: Route.MetaArgs) {
  if (!chart) return [{ title: `${m.public_charts_title()} - ${m.site_name()}` }, { name: "robots", content: "noindex" }];
  const origin = originFrom(matches); const canonical = canonicalLink(origin, location.pathname);
  const description = Array.from((chart.description || chart.artist).replace(/\s+/g, " ").trim()).slice(0,160).join("");
  return [{ title: `${chart.title} - ${m.site_name()}` }, { name: "description", content: description }, canonical,
    ...localeAlternates(origin, location.pathname),
    ...openGraph({ title: chart.title, description, url: canonical.href, locale: getLocale(), siteName: m.site_name() })];
}
export default function PublicChartDetail({ loaderData: chart }: Route.ComponentProps) {
  const location = useLocation();
  const me = useDiscussionUser();
  const returnState = publicListReturnState(location.state);
  const returnHref = returnState?.publicListHref;
  const canPreview = chart.summary.difficulties.some(row => row.previewSupported);
  const returnLabel = !returnHref ? m.public_charts_title()
    : /\/me\/favorites$/.test(returnHref.split("?")[0]!) ? m.my_favorites()
    : /^\/(?:(?:en|ja)\/)?u\//.test(returnHref) ? m.public_chart_back_author()
    : m.public_chart_back_results();
  const authorHref = chart.author ? localizeHref(`/u/${chart.author.publicId ?? chart.author.id}`) : undefined;
  const sharedPreview = chart.share ? previewShareParams(chart.share).toString() : undefined;

  return (
    <main className="community-chart-page community-catalog-detail">
      <nav className="community-chart-breadcrumb" aria-label={m.ui_content_navigation()}>
        <Link
          to={returnHref ?? localizeHref("/charts")}
          prefetch="intent"
          state={returnState ? publicListBackState(returnState) : undefined}
          className={textLinkClass}
        >
          {returnLabel}
        </Link>
        <ChevronRightIcon className="size-4 shrink-0" aria-hidden="true" />
        <span aria-current="page">{chart.title}</span>
      </nav>

      <header className="community-chart-detail-header">
        <div className="community-chart-detail-identity">
          <div className="community-chart-cover-frame">
            <PublicCover key={`${chart.id}/${chart.versionId}`} chart={chart} priority />
          </div>
          <div className="community-chart-detail-title">
            <PageTitle description={chart.artist}>{chart.title}</PageTitle>
            <div className="community-chart-detail-author">
              {chart.author && authorHref ? (
                <Link to={authorHref} prefetch="intent" state={returnState} className="community-chart-detail-author-link">
                  <Avatar image={chart.author.image} id={chart.author.id} name={chart.author.name} size={24} />
                  <span>{m.public_chart_author({ name: chart.author.name })}</span>
                </Link>
              ) : <span>{m.public_chart_author({ name: m.public_chart_anonymous() })}</span>}
              <span>{m.chart_version({ number: String(chart.ordinal) })}</span>
            </div>
          </div>
        </div>

        <section className="community-chart-download-panel" aria-labelledby="chart-download-heading">
          <h2 id="chart-download-heading" className="sr-only">{m.ui_download_chart()}</h2>
          <ChartDownloadAction
            directDownload={!chart.casDownload}
            key={`${chart.publicId}/${chart.versionId}`}
            publicId={chart.publicId}
            versionId={chart.versionId}
            size={chart.sourceSize}
            title={chart.title}
          />
        </section>

        <Toolbar aria-label={m.public_chart_actions()} className="community-public-commands community-chart-detail-secondary-actions">
          {canPreview && chart.summary.audio ? <Button asChild size="sm"><Link prefetch="intent" to={localizeHref(`/charts/${encodeURIComponent(chart.publicId)}/play${chart.share ? `?difficulty=${chart.share.difficulty}` : ""}`)}>{m.play_title()}</Link></Button> : null}
          {canPreview ? <Toolbar.Link href="#chart-preview" icon={<PlayCircleIcon aria-hidden="true" />}>{m.public_chart_preview_action()}</Toolbar.Link> : null}
          <ShareChartButton key={chart.id} title={chart.title} publicId={chart.publicId} searchParams={sharedPreview} quiet />
          <Toolbar.Link href="#chart-discussion" icon={<MessageSquareIcon aria-hidden="true" />}>{m.discussion_comments()}</Toolbar.Link>
        </Toolbar>
      </header>

      <div className="community-chart-detail-workspace">
        {canPreview || chart.shareInvalid ? <div className="community-chart-detail-primary">
          {chart.shareInvalid ? <p role="status" className="text-base text-muted-foreground">{m.discovery_share_invalid()}</p> : null}
          {canPreview ? (
            <PrivateChartPreview
              enableShare
              initialDifficulty={chart.share?.difficulty}
              initialPosition={chart.share?.seconds ?? 0}
              sectionId="chart-preview"
              key={`${chart.id}/${chart.versionId}/${chart.share?.difficulty ?? ""}/${chart.share?.seconds ?? ""}`}
              id={chart.publicId}
              versionId={chart.versionId}
              summary={chart.summary}
              assetUrl={publicChartAssetUrl}
            />
          ) : null}
        </div> : null}
        <div className="community-chart-detail-sidebar">
          <section id="chart-difficulties" className="community-chart-detail-difficulties community-chart-detail-card">
            <h2 className="community-section-title">{m.chart_difficulties()}</h2>
            {!canPreview ? <p className="text-base text-muted-foreground">{m.public_chart_preview_unavailable()}</p> : null}
            <ChartSummary summary={chart.summary} />
          </section>
          <section className="community-chart-detail-community community-chart-detail-card" aria-label={m.public_chart_actions()}>
            <ChartEngagement key={chart.publicId} publicId={chart.publicId} />
            <ChartCommunityActions chart={chart} />
            {chart.author?.publicId ? (
              <Toolbar aria-label={m.chat_contact_publisher()} className="community-public-commands community-chart-author-actions">
                <FollowAuthor publicId={chart.author.publicId} quiet />
                {chart.author.id !== me?.id ? <Toolbar.Link href={`${localizeHref("/me/messages")}?${new URLSearchParams({ contact: chart.author.publicId, chart: chart.publicId })}`}>{m.chat_contact_publisher()}</Toolbar.Link> : null}
              </Toolbar>
            ) : null}
          </section>
        </div>
        <section id="chart-information" aria-label={m.chart_metadata_heading()} className="community-chart-detail-information community-chart-detail-card">
          <h2 className="community-section-title">{m.ui_chart_overview()}</h2>
          {chart.tags.length ? <PublicChartTags tags={chart.tags} /> : null}
          {chart.aliases?.length ? <p className="text-base">{m.discovery_aliases()}: {chart.aliases.join(" · ")}</p> : null}
          {chart.description ? <div><h3 className="font-semibold">{m.chart_metadata_description()}</h3><p className="whitespace-pre-wrap">{chart.description}</p></div> : null}
          {chart.credits ? <div><h3 className="font-semibold">{m.chart_metadata_credits()}</h3><p className="whitespace-pre-wrap">{chart.credits}</p></div> : null}
          {chart.releaseNote ? <div><h3 className="font-semibold">{m.chart_metadata_release_note()}</h3><p className="whitespace-pre-wrap">{chart.releaseNote}</p></div> : null}
          <div className="community-chart-detail-version">
            <LocalTime className="text-base text-muted-foreground" value={chart.updatedAt} dateOnly label={date => m.public_chart_updated({ date })} />
            <details className="community-chart-download-source">
              <summary>{chart.casDownload ? m.chart_publication_version() : m.ui_source_details()}</summary>
              <p>{m.chart_publication_version_id({ id: chart.versionId })}</p>
              {!chart.casDownload ? <p>{m.public_chart_download_hint()}</p> : null}
            </details>
          </div>
        </section>
        <div className="community-chart-detail-discussion">
          <ChartDiscussion authorId={chart.author?.id} chartId={chart.publicId} versionId={chart.versionId} summary={chart.summary} />
        </div>
      </div>

      <DeferredRecommendation items={chart.related} title={m.chart_metadata_related()} id="chart-recommendations">{related => related === null || related?.length || authorHref ? (
        <section id="chart-recommendations" className="community-catalog-section" aria-label={m.chart_metadata_related()}>
          <h2 className="community-section-title">{m.chart_metadata_related()}</h2>
          {related?.length ? (
            <MotionGroup as="ul" className={PUBLIC_CHART_GRID_CLASS}>
              {related.map(item => <li key={item.id}><PublicChartCard chart={item} headingLevel={3} /></li>)}
            </MotionGroup>
          ) : related === null ? <p role="status" className="community-public-unavailable">{m.chart_metadata_related_unavailable()}</p>
            : authorHref ? <Link className={textLinkClass} to={authorHref}>{m.public_chart_back_author()}</Link> : null}
        </section>
      ) : null}</DeferredRecommendation>
      <DeferredRecommendation items={chart.other} title={m.discovery_other_works()}>{other => other === null || other?.length ? (
        <section className="community-catalog-section">
          <h2 className="community-section-title">{m.discovery_other_works()}</h2>
          {other === null ? <p role="status" className="community-public-unavailable">{m.discovery_unavailable()}</p> : (
            <MotionGroup as="ul" className={PUBLIC_CHART_GRID_CLASS}>
              {other.map(item => <li key={item.publicId}><PublicChartCard chart={item} headingLevel={3} /></li>)}
            </MotionGroup>
          )}
        </section>
      ) : null}</DeferredRecommendation>
      <DeferredRecommendation items={chart.lists} title={m.discovery_containing_lists()}>{lists => lists === null || lists?.length ? (
        <section className="community-catalog-section">
          <h2 className="community-section-title">{m.discovery_containing_lists()}</h2>
          {lists === null ? <p role="status" className="community-public-unavailable">{m.discovery_unavailable()}</p> : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {lists.map(list => <li key={list.publicId}><PublicListCard list={list} headingLevel={3} /></li>)}
            </ul>
          )}
        </section>
      ) : null}</DeferredRecommendation>
    </main>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <ErrorCard error={error} />; }

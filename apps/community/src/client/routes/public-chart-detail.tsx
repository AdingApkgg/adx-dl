import { MotionGroup, MotionSurface } from "../components/motion-ui";
import {discoveryApi} from "../queries/discovery";
import {parsePreviewShare,type PreviewShare} from "@/shared/discovery-search";
import {PublicListCard} from "../components/library-ui";
import { DownloadImportGuideLink } from "../components/download-actions";
import { ChartDownloadAction } from "../components/chart-download-action";
import { FollowAuthor } from "../components/follow-author";
import {ChartDiscussion} from "../components/chart-discussion";
import { ChevronRightIcon, DownloadIcon, InfoIcon, LayersIcon, ListMusicIcon, MessageCircleIcon, PlayCircleIcon } from "lucide-react";
import { ChartEngagement } from "../components/community-stats";
import { ChartCommunityActions } from "../components/chart-community-actions";
import { ShareChartButton } from "../components/share-chart-button";
import { Button } from "@astrodx/ui/components/button";
import { data, Link, redirect, useLocation } from "react-router";
import { publicListBackState, publicListReturnState } from "../lib/public-chart-navigation";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import type { PublicChartDto } from "@/shared/charts";
import type { ChartDifficulty } from "@/shared/charts";
import { ApiError } from "@/shared/api-client";
import { apiContext } from "@/shared/router-context";
import { Avatar } from "../components/avatar";
import { ChartSummary } from "../components/chart-summary";
import { ErrorCard } from "../components/error-card";
import { PageTitle, textLinkClass } from "../components/page-title";
import { PrivateChartPreview } from "../components/private-chart-preview";
import { canonicalLink, localeAlternates, openGraph, originFrom } from "../lib/seo";
import { publicChartAssetUrl, publicChartsApi } from "../queries/public-charts";
import { hardestDifficulties, PUBLIC_CHART_GRID_CLASS, PublicChartCard, PublicChartTags, PublicCover, PublicDifficultyPill } from "../components/public-chart-card";
import { publicHeaders } from "./public-charts";
import type { Route } from "./+types/public-chart-detail";
export function headers() { return publicHeaders; }
export function shouldRevalidate() { return true; }
export async function loader({ context, params, request }: Route.LoaderArgs) {
  let chart: PublicChartDto;
  try { chart = await publicChartsApi(context.get(apiContext)).get(params.id); }
  catch (error) {
    throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: publicHeaders });
  }
  // Authorize first on every visit. A cached permanent redirect must not outlive withdrawal.
  if (params.id !== chart.publicId) {
    const target = new URL(request.url);
    target.pathname = target.pathname.replace(/\/charts\/[^/]+\/?$/i, `/charts/${chart.publicId}`);
    return redirect(target.pathname + target.search, { status: 302, headers: publicHeaders });
  }
  let related: PublicChartDto[] | null = null;
  try { related = await publicChartsApi(context.get(apiContext)).related(chart.publicId); } catch {}
  let share:PreviewShare|null=null,shareInvalid=false;
  try{share=parsePreviewShare(new URL(request.url).searchParams);if(share&&!chart.summary.difficulties.some(d=>d.difficulty===share!.difficulty&&d.previewSupported)){share=null;shareInvalid=true;}}catch{shareInvalid=true;}
  const [other,lists]=await Promise.all([chart.author?.publicId?publicChartsApi(context.get(apiContext)).list(undefined,7,{author:chart.author.publicId}).then(p=>p.items.filter(c=>c.publicId!==chart.publicId).slice(0,6)).catch(()=>null):Promise.resolve([]),discoveryApi(context.get(apiContext)).lists(chart.publicId).catch(()=>null)]);
  return data({ ...chart, related,other,lists,share,shareInvalid }, { headers: publicHeaders });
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
  const returnState = publicListReturnState(location.state);
  const returnHref = returnState?.publicListHref;
  const canPreview = chart.summary.difficulties.some(row => row.previewSupported);
  const showRelated = Boolean(chart.related?.length || chart.related === null || chart.author);
  const returnLabel = !returnHref ? m.public_charts_title()
    : /\/me\/favorites$/.test(returnHref.split("?")[0]!) ? m.my_favorites()
    : /^\/(?:(?:en|ja)\/)?u\//.test(returnHref) ? m.public_chart_back_author()
    : m.public_chart_back_results();
  const sections = [
    ...(canPreview ? [{ id: "chart-preview", label: m.public_chart_preview(), icon: PlayCircleIcon }] : []),
    { id: "chart-information", label: m.ui_chart_overview(), icon: InfoIcon },
    { id: "chart-difficulties", label: m.chart_difficulties(), icon: LayersIcon },
    { id: "chart-discussion", label: m.discussion_comments(), icon: MessageCircleIcon },
    ...(showRelated ? [{ id: "chart-recommendations", label: m.ui_chart_recommendations(), icon: ListMusicIcon }] : []),
  ];
  function previewDifficulty(difficulty: ChartDifficulty) {
    if (!chart.summary.difficulties.some(row => row.difficulty === difficulty && row.previewSupported)) return;
    window.dispatchEvent(new CustomEvent("community-preview-seek", {detail:{id:chart.publicId,versionId:chart.versionId,difficulty,ms:0}}));
  }
  return <main className="community-chart-page community-catalog-detail">
    <div className="community-chart-breadcrumb">
      <Link to={returnHref ?? localizeHref("/charts")} state={returnState ? publicListBackState(returnState) : undefined} className={textLinkClass}>{returnLabel}</Link>
      <ChevronRightIcon className="size-4 shrink-0" aria-hidden="true" />
      <span aria-current="page" className="truncate">{chart.title}</span>
    </div>
    <section className="community-chart-detail-hero community-panel" aria-label={chart.title}>
      <div className="community-chart-detail-header">
        <div className="community-chart-detail-identity">
          <MotionSurface tone="feature" className="community-chart-cover-frame">
            <PublicCover key={`${chart.id}/${chart.versionId}`} chart={chart} priority />
          </MotionSurface>
          <div className="community-chart-detail-title">
            <p className="community-chart-detail-version">{m.chart_version({ number: String(chart.ordinal) })}</p>
            <PageTitle description={chart.artist}>{chart.title}</PageTitle>
            {chart.summary.difficulties.length > 0 ? <ul aria-label={m.chart_difficulties()} className="community-chart-card-levels">
              {hardestDifficulties(chart.summary.difficulties).map(row => <li key={row.difficulty}><PublicDifficultyPill row={row} compact /></li>)}
            </ul> : null}
          </div>
        </div>
        <section className="community-chart-download-panel" aria-labelledby="chart-download-heading">
          <h2 id="chart-download-heading" className="community-section-title flex items-center gap-2">
            <DownloadIcon className="size-4 shrink-0" aria-hidden="true" />{m.ui_download_chart()}
          </h2>
          <ChartDownloadAction directDownload={!chart.casDownload} key={`${chart.publicId}/${chart.versionId}`} publicId={chart.publicId} versionId={chart.versionId} size={chart.sourceSize} title={chart.title} />
          <details className="community-source-details">
            <summary>{m.ui_source_details()}</summary>
            <p>{m.chart_publication_version_id({id:chart.versionId})}</p>
            <p className="mt-2">{m.public_chart_download_hint()}</p>
          </details>
          <div className="community-chart-download-help"><DownloadImportGuideLink /></div>
          {!canPreview ? <p className="text-sm text-muted-foreground">{m.public_chart_preview_unavailable()}</p> : null}
        </section>
      </div>
      <div className="community-chart-detail-support">
        <div className="community-chart-detail-author">
          {chart.author ? <Link to={localizeHref(`/u/${chart.author.publicId ?? chart.author.id}`)} state={returnState} className="community-chart-detail-author-link">
            <Avatar image={chart.author.image} id={chart.author.id} name={chart.author.name} size={30} />
            <span>{m.public_chart_author({ name: chart.author.name })}</span>
          </Link> : <p className="text-sm text-muted-foreground">{m.public_chart_author({ name: m.public_chart_anonymous() })}</p>}
          {chart.author?.publicId ? <FollowAuthor publicId={chart.author.publicId} /> : null}
        </div>
        <div role="group" aria-label={m.public_chart_actions()} className="community-chart-detail-primary-actions">
          {canPreview ? <Button asChild variant="secondary" className="min-h-11"><a href="#chart-preview"><PlayCircleIcon aria-hidden="true" />{m.public_chart_preview_action()}</a></Button> : null}
          <ShareChartButton key={chart.id} title={chart.title} publicId={chart.publicId} />
        </div>
      </div>
      <div className="community-chart-detail-community">
        <ChartEngagement key={chart.publicId} publicId={chart.publicId} />
        <ChartCommunityActions chart={chart} />
      </div>
    </section>
    <nav aria-label={m.ui_content_navigation()} className="community-content-nav community-chart-section-nav">
      {sections.map(({id, label, icon: Icon}) => <a key={id} href={`#${id}`}><Icon className="size-4 shrink-0" aria-hidden="true" />{label}</a>)}
    </nav>
    {chart.shareInvalid?<p role="status" className="community-panel text-sm text-muted-foreground">{m.discovery_share_invalid()}</p>:null}
    <PrivateChartPreview enableShare initialDifficulty={chart.share?.difficulty} initialPosition={chart.share?.seconds??0} sectionId="chart-preview" key={`${chart.id}/${chart.versionId}/${chart.share?.difficulty??""}/${chart.share?.seconds??""}`} id={chart.publicId} versionId={chart.versionId} summary={chart.summary} assetUrl={publicChartAssetUrl} />
    <div className="community-chart-detail-facts">
    <section id="chart-information" aria-label={m.chart_metadata_heading()} className="community-panel community-chart-detail-information"><h2 className="community-section-title">{m.ui_chart_overview()}</h2>
      <time className="block text-sm text-muted-foreground" dateTime={chart.updatedAt}>{m.public_chart_updated({ date: chart.updatedAt.slice(0, 10) })}</time>
      <PublicChartTags tags={chart.tags} />
      {!chart.tags.length&&!chart.aliases?.length&&!chart.description&&!chart.credits&&!chart.releaseNote?<p className="text-sm text-muted-foreground">{m.ui_chart_information_empty()}</p>:null}
      {chart.aliases?.length?<p className="break-words text-sm">{m.discovery_aliases()}: {chart.aliases.join(" · ")}</p>:null}
      {chart.description ? <div><h3 className="font-semibold">{m.chart_metadata_description()}</h3><p className="whitespace-pre-wrap break-words">{chart.description}</p></div> : null}
      {chart.credits ? <div><h3 className="font-semibold">{m.chart_metadata_credits()}</h3><p className="whitespace-pre-wrap break-words">{chart.credits}</p></div> : null}
      {chart.releaseNote ? <div><h3 className="font-semibold">{m.chart_metadata_release_note()}</h3><p className="whitespace-pre-wrap break-words">{chart.releaseNote}</p></div> : null}
    </section>
    <section id="chart-difficulties" className="community-panel community-chart-detail-difficulties"><div><h2 className="community-section-title">{m.chart_difficulties()}</h2><p className="mt-1 text-sm text-muted-foreground">{m.ui_chart_difficulty_hint()}</p></div><ChartSummary summary={chart.summary} onPreview={previewDifficulty}/></section>
    </div>
    <ChartDiscussion chartId={chart.publicId} versionId={chart.versionId} summary={chart.summary}/>
    {showRelated ? <section id="chart-recommendations" className="community-catalog-section" aria-label={m.chart_metadata_related()}><h2 className="community-section-title">{m.chart_metadata_related()}</h2>
      {chart.related?.length ? <MotionGroup as="ul" className={PUBLIC_CHART_GRID_CLASS}>{chart.related.map(item => <li key={item.id}><PublicChartCard chart={item} headingLevel={3} /></li>)}</MotionGroup> : chart.related === null ? <p role="status">{m.chart_metadata_related_unavailable()}</p> : chart.author ? <Link className={textLinkClass} to={localizeHref(`/u/${chart.author.publicId ?? chart.author.id}`)}>{m.public_chart_back_author()}</Link> : null}
    </section> : null}
    {chart.other===null?<p role="status">{m.discovery_unavailable()}</p>:chart.other?.length?<section className="community-catalog-section"><h2 className="community-section-title">{m.discovery_other_works()}</h2><MotionGroup as="ul" className={PUBLIC_CHART_GRID_CLASS}>{chart.other.map(c=><li key={c.publicId}><PublicChartCard chart={c} headingLevel={3}/></li>)}</MotionGroup></section>:null}
    {chart.lists===null?<p role="status">{m.discovery_unavailable()}</p>:chart.lists?.length?<section className="community-catalog-section"><h2 className="community-section-title">{m.discovery_containing_lists()}</h2><ul className="grid gap-3 sm:grid-cols-2">{chart.lists.map(l=><li key={l.publicId}><PublicListCard list={l}/></li>)}</ul></section>:null}
  </main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <ErrorCard error={error} />; }

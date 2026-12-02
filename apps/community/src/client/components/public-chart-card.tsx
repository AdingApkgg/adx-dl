import { MotionSurface } from "./motion-ui";
import { MotionArtwork } from "./motion-artwork";
import {Music2Icon} from "lucide-react";
import { ScrollingChartLabel } from "./scrolling-chart-label";
import {SearchText} from "./search-text";
import {ChartSelection} from "./library-selection";
import { cn } from "@astrodx/ui/lib/utils";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import type { ChartDifficulty, ChartDifficultySummary, PublicChartDto } from "@/shared/charts";
import { publicListCursors } from "../lib/public-chart-navigation";
import { publicChartAssetUrl } from "../queries/public-charts";

export const PUBLIC_CHART_GRID_CLASS = "grid list-none grid-cols-2 gap-3 p-0 sm:gap-4 md:grid-cols-3 xl:grid-cols-4";

// Same slot names and light/dark palette as the web main site's difficulty pills.
const difficultyStyles: Record<ChartDifficulty, { name: string; tone: string }> = {
  1: { name: "", tone: "border-border bg-muted text-muted-foreground" },
  2: { name: "BASIC", tone: "border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
  3: { name: "ADVANCED", tone: "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  4: { name: "EXPERT", tone: "border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300" },
  5: { name: "MASTER", tone: "border-violet-500/45 bg-violet-500/15 text-violet-700 dark:text-violet-300" },
  6: { name: "Re:MASTER", tone: "border-fuchsia-400/45 bg-fuchsia-400/12 text-fuchsia-700 dark:text-fuchsia-200" },
  7: { name: "宴", tone: "border-pink-500/45 bg-pink-500/15 text-pink-700 dark:text-pink-300" },
};

export function publicDifficultyName(difficulty: ChartDifficulty): string {
  return difficultyStyles[difficulty].name || m.chart_difficulty({ difficulty: String(difficulty) });
}
export function hardestDifficulties(rows: readonly ChartDifficultySummary[]) {
  const rank = (level: string | null) => {
    const match = level?.trim().match(/^(\d+(?:\.\d+)?)(\+)?/);
    return match ? Number(match[1]) + (match[2] ? 0.5 : 0) : -1;
  };
  return [...rows].sort((a, b) =>
    rank(b.level) - rank(a.level) || b.difficulty - a.difficulty
  );
}

export function PublicDifficultyPill({ row }: { row: ChartDifficultySummary }) {
  const style = difficultyStyles[row.difficulty];
  return <span className={cn("inline-flex max-w-full flex-wrap items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums", style.tone)}>
    <span>{style.name || m.chart_difficulty({ difficulty: String(row.difficulty) })}</span>
    <span className="break-all">{row.level || "—"}</span>
    {!row.previewSupported ? <span className="font-normal">· {m.chart_unsupported()}</span> : null}
  </span>;
}

export function PublicCover({ chart, card = false, priority = false }: { chart: PublicChartDto; card?: boolean; priority?: boolean }) {
  const [failed, setFailed] = useState(false);
  return <MotionArtwork zoom={!card}><div className={cn("relative aspect-square overflow-hidden bg-muted", !card && "border-b border-border/60")}>
    {chart.summary.hasCover && !failed ? <img src={publicChartAssetUrl(chart.publicId, chart.versionId, "cover")} alt="" loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} decoding="async" width={512} height={512} className="h-full w-full object-contain" onError={() => setFailed(true)} /> :
      <div className="community-chart-cover-placeholder"><Music2Icon aria-hidden="true" className="size-10 opacity-40"/><span>{m.chart_cover()} · {m.chart_missing()}</span></div>}
  </div></MotionArtwork>;
}
export function PublicChartCard({ chart, headingLevel = 2, query="",selectable=true, motionTone="content" }: { chart: PublicChartDto; headingLevel?: 2 | 3; query?:string;selectable?:boolean;motionTone?:"content"|"feature" }) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const location = useLocation();
  const href = `${location.pathname}${location.search}`;
  const favorites = /\/me\/favorites$/.test(location.pathname);
  const privateCursors: unknown[] = location.state?.socialPageScope === "/me/favorites:" && Array.isArray(location.state?.socialCursors) ? location.state.socialCursors.slice(-100) : [];
  const privateHistory = privateCursors.filter((cursor): cursor is string => typeof cursor === "string" && (cursor === "" || /^[A-Za-z0-9_-]{1,512}$/.test(cursor)))
    .map(cursor => location.pathname + (cursor ? `?cursor=${cursor}` : ""));
  const history = publicListCursors(favorites ? privateHistory : location.state?.publicChartCursors, href);
  return <MotionSurface as="article" tone={motionTone} hover className="community-chart-card"><Link to={localizeHref(`/charts/${chart.publicId}`)} state={{ publicListHref: href, publicListCursors: history }} className="group flex min-w-0 flex-1 flex-col focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
    <PublicCover key={`${chart.id}/${chart.versionId}`} chart={chart} card />
    <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-3 sm:p-4">
      <Heading className="min-w-0 font-semibold leading-snug"><ScrollingChartLabel text={chart.title}><SearchText text={chart.title} query={query} /></ScrollingChartLabel></Heading>
      <p className="min-w-0 text-sm text-muted-foreground"><ScrollingChartLabel text={chart.artist || "—"} /></p>
      <p className="line-clamp-1 text-xs text-muted-foreground">{m.public_chart_author({ name: chart.author?.name ?? m.public_chart_anonymous() })}</p>
      <ul className="mt-auto flex flex-wrap gap-1.5">{hardestDifficulties(chart.summary.difficulties).map(row => <li key={row.difficulty} className="max-w-full">
        <PublicDifficultyPill row={row} />
      </li>)}</ul>
    </div>
  </Link><PublicChartTags tags={chart.tags} />{selectable?<ChartSelection publicId={chart.publicId}/>:null}</MotionSurface>;
}

export function PublicChartTags({ tags }: { tags: PublicChartDto["tags"] }) {
  return tags?.length ? <ul aria-label={m.chart_metadata_tags()} className="flex flex-wrap gap-2 p-3">{tags.map(tag => <li key={tag.key}><Link className="rounded-full border px-2 py-1 text-xs hover:underline" to={localizeHref(`/charts?${new URLSearchParams({ tag: tag.key })}`)}>{tag.label}</Link></li>)}</ul> : null;
}

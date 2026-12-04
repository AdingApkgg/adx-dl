import { Card } from "@fluentui/react-components";
import { Music2Icon } from "@/client/components/ui/icons";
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

export const PUBLIC_CHART_GRID_CLASS = "community-chart-grid grid list-none grid-cols-2 p-0 md:grid-cols-3 xl:grid-cols-4";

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

export function PublicDifficultyPill({ row, compact = false }: { row: ChartDifficultySummary; compact?: boolean }) {
  const style = difficultyStyles[row.difficulty];
  return <span className={cn("community-catalog-difficulty inline-flex max-w-full flex-wrap items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums", compact && "is-compact", style.tone)}>
    <span>{style.name || m.chart_difficulty({ difficulty: String(row.difficulty) })}</span>
    <span className="break-all">{row.level || "—"}</span>
    {!row.previewSupported ? <span className="community-catalog-difficulty-support font-normal">· {m.chart_unsupported()}</span> : null}
  </span>;
}

export function PublicCover({ chart, priority = false }: { chart: PublicChartDto; priority?: boolean }) {
  const [failed, setFailed] = useState(false);
  return <div className="community-chart-cover" data-cover-fit="contain">
    {chart.summary.hasCover && !failed ? <img src={publicChartAssetUrl(chart.publicId, chart.versionId, "cover")} alt="" loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} decoding="async" width={512} height={512} className="h-full w-full object-contain" onError={() => setFailed(true)} /> :
      <div className="community-chart-cover-placeholder"><Music2Icon aria-hidden="true" className="size-10 opacity-40"/><span>{m.chart_cover()} · {m.chart_missing()}</span></div>}
  </div>;
}
export type PublicChartMatch = { label: string; text: string };

export function PublicChartCard({ chart, headingLevel = 2, query = "", match, maxDifficulties, selectedDifficulty, selectable = true, layout = "grid", coverPriority = false }: {
  chart: PublicChartDto;
  headingLevel?: 2 | 3;
  query?: string;
  match?: PublicChartMatch;
  maxDifficulties?: number;
  selectedDifficulty?: ChartDifficulty;
  selectable?: boolean;
  layout?: "grid" | "list" | "feature";
  coverPriority?: boolean;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const location = useLocation();
  const href = `${location.pathname}${location.search}`;
  const favorites = /\/me\/favorites$/.test(location.pathname);
  const privateCursors: unknown[] = location.state?.socialPageScope === "/me/favorites:" && Array.isArray(location.state?.socialCursors) ? location.state.socialCursors.slice(-100) : [];
  const privateHistory = privateCursors.filter((cursor): cursor is string => typeof cursor === "string" && (cursor === "" || /^[A-Za-z0-9_-]{1,512}$/.test(cursor)))
    .map(cursor => location.pathname + (cursor ? `?cursor=${cursor}` : ""));
  const history = publicListCursors(favorites ? privateHistory : location.state?.publicChartCursors, href);
  const rows = hardestDifficulties(chart.summary.difficulties);
  const difficulties = rows.slice(0, maxDifficulties ?? (layout === "feature" ? 3 : rows.length));
  if (maxDifficulties && selectedDifficulty && !difficulties.some(row => row.difficulty === selectedDifficulty)) {
    const selected = rows.find(row => row.difficulty === selectedDifficulty);
    if (selected) difficulties[maxDifficulties - 1] = selected;
  }
  const omitted = maxDifficulties ? rows.filter(row => !difficulties.includes(row)) : [];
  const omittedLabel = omitted.map(row => [publicDifficultyName(row.difficulty), row.level].filter(Boolean).join(" ")).join(" · ");
  return <article className="community-chart-asset">
    <Card appearance={layout === "list" ? "outline" : "filled"} focusMode="off" className="community-chart-card" data-chart-card-layout={layout}>
      <Link to={localizeHref(`/charts/${chart.publicId}`)} prefetch="intent" state={{ publicListHref: href, publicListCursors: history }}
        className="community-chart-card-link group min-w-0">
        <div className="community-chart-card-cover">
          <PublicCover key={`${chart.id}/${chart.versionId}`} chart={chart} priority={coverPriority} />
        </div>
        <div className="community-chart-card-body">
          <div className="community-chart-card-heading">
            <Heading className="community-chart-card-title" title={chart.title}>
              <SearchText text={chart.title} query={query} />
            </Heading>
            <p className="community-chart-card-artist" title={chart.artist}>{chart.artist || "—"}</p>
          </div>
          {difficulties.length ? <ul aria-label={m.chart_difficulties()} className="community-chart-card-levels">
            {difficulties.map(row => <li key={row.difficulty}><PublicDifficultyPill row={row} compact /></li>)}
            {omitted.length ? <li className="community-chart-difficulty-more" title={omittedLabel}>
              <span aria-hidden="true">+{omitted.length}</span><span className="sr-only">{omittedLabel}</span>
            </li> : null}
          </ul> : null}
          {match ? <p className="community-chart-card-match" title={match.text}>
            <span className="font-semibold">{match.label}</span> · <SearchText text={match.text} query={query} />
          </p> : null}
          <p className="community-chart-card-author">{m.public_chart_author({ name: chart.author?.name ?? m.public_chart_anonymous() })}</p>
        </div>
      </Link>
      {(layout === "grid" && chart.tags?.length) || selectable ? <div className="community-chart-card-footer">
        {layout === "grid" ? <PublicChartTags tags={chart.tags} /> : null}
        {selectable ? <ChartSelection publicId={chart.publicId} /> : null}
      </div> : null}
    </Card>
  </article>;
}

export function PublicChartTags({ tags }: { tags: PublicChartDto["tags"] }) {
  return tags?.length ? <ul aria-label={m.chart_metadata_tags()} className="community-catalog-tags">
    {tags.map(tag => <li key={tag.key}><Link to={localizeHref(`/charts?${new URLSearchParams({ tag: tag.key })}`)}>{tag.label}</Link></li>)}
  </ul> : null;
}

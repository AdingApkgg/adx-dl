import { CHART_AUDIO_MIMES } from "@/shared/chart-audio";
import type { ChartDifficulty, ChartDifficultySummary, PublicChartDto } from "@/shared/charts";
import { parsePublicChartFilters, type PublicChartFilters } from "@/shared/public-chart-search";
import type { publicChartsApi } from "../queries/public-charts";
import { isPlaySetItem, type PlaySetItem, samePlaySetScope } from "./play-set";

export const PLAY_CATALOG_SORTS = ["relevance", "updated", "published", "collected", "title"] as const;
export const PLAY_CATALOG_DIFFICULTIES = [1, 2, 3, 4, 5, 6, 7] as const;
export type PlayCatalogFilters = Pick<PublicChartFilters, "q" | "sort" | "difficulty">;
export type PlayCatalogSong = { chart: PublicChartDto; slots: { item: PlaySetItem; row: ChartDifficultySummary }[] };

/** Metadata eligibility only; the full player still validates the actual chart and audio at startup. */
export function playableCatalogSong(chart: PublicChartDto, difficulty?: ChartDifficulty): PlayCatalogSong | null {
  const audio = chart.summary.audio;
  if (!audio || !CHART_AUDIO_MIMES.includes(audio.mime)
    || !Number.isSafeInteger(audio.size) || audio.size < 1 || audio.size > 33_554_432) return null;
  const slots: PlayCatalogSong["slots"] = [];
  for (const row of chart.summary.difficulties) {
    if ((difficulty !== undefined && row.difficulty !== difficulty) || row.previewSupported !== true
      || row.noteCount === null || !Number.isSafeInteger(row.noteCount) || row.noteCount < 1 || row.noteCount > 100_000
      || row.durationMs === null || !Number.isSafeInteger(row.durationMs) || row.durationMs < 0 || row.durationMs > 3_600_000) continue;
    const item = { chartId: chart.publicId, versionId: chart.versionId, difficulty: row.difficulty, title: chart.title };
    if (isPlaySetItem(item) && !slots.some(slot => slot.item.difficulty === item.difficulty)) slots.push({ item, row });
  }
  if (!slots.length) return null;
  return { chart, slots: slots.sort((a, b) => a.item.difficulty - b.item.difficulty) };
}

export function isCurrentPlaySetItem(chart: PublicChartDto, item: PlaySetItem): boolean {
  return playableCatalogSong(chart, item.difficulty)?.slots.some(slot => samePlaySetScope(slot.item, item)) ?? false;
}

export function parsePlayCatalogFilters({ q, sort, difficulty }: PlayCatalogFilters): PublicChartFilters {
  return parsePublicChartFilters({ q, sort, difficulty: difficulty === undefined ? undefined : String(difficulty), preview: "1" });
}

export async function fetchPlayCatalogPage(
  list: ReturnType<typeof publicChartsApi>["list"], filters: PlayCatalogFilters, cursor?: string, signal?: AbortSignal,
) {
  const parsed = parsePlayCatalogFilters(filters);
  const { items, nextCursor } = await list(cursor, 20, parsed, signal);
  const songs: PlayCatalogSong[] = [];
  for (const chart of items) {
    const song = playableCatalogSong(chart, parsed.difficulty);
    if (song && !songs.some(entry => entry.chart.publicId === chart.publicId)) songs.push(song);
  }
  return { songs, nextCursor: nextCursor === cursor ? null : nextCursor };
}

/** Random is uniform over playable titles shown on the current page, not all published slots. */
export function pickPlayCatalogSong(songs: readonly PlayCatalogSong[], random = Math.random): PlayCatalogSong | null {
  return songs[Math.floor(random() * songs.length)] ?? null;
}

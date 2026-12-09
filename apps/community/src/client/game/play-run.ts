import { parseSimaiChart } from "@lxns-network/maimai-chart-engine/parser";
import { TimingTimeline } from "@lxns-network/maimai-chart-engine/timing";
import type { ChartDifficulty, ChartDifficultySummary } from "@/shared/charts";
import { normalizeChartMaidata } from "@/shared/charts-maidata";
import type { NormalizedPlayRunOptions } from "./play-run-options";
import type { PlaySettings } from "./play-storage";
import { buildPlayables, chartTiming, customizeRunChart, playableEnd } from "./wm/play";

type TimingSettings = Pick<PlaySettings, "offsetMs" | "judgeA">;
export function resolvePlayDifficulty(rows: readonly Pick<ChartDifficultySummary, "difficulty" | "previewSupported">[], requested: string | null): ChartDifficulty | null {
  const available = rows.filter(row => row.previewSupported);
  return (available.find(row => String(row.difficulty) === requested) ?? available[0])?.difficulty ?? null;
}

export function visualTime(raw: number, settings: TimingSettings, playbackRate = 1) {
  return raw - (settings.offsetMs / 1000 + settings.judgeA / 60) * playbackRate;
}

// Always leave a 1.5 wall-second start cue, even with early notes or a negative device offset.
export function runLeadIn(firstNote: number, settings: TimingSettings, playbackRate = 1, startSec = 0): number {
  const firstRaw = firstNote - visualTime(0, settings, playbackRate);
  return Math.min(startSec, firstRaw) - 1.5 * playbackRate;
}

export function canFinishRun(raw: number, audioDuration: number, settledAt: number): boolean {
  return raw >= audioDuration && raw - settledAt >= 0.8;
}

const MAX_RUN_SECONDS = 3600;
const MAX_CHART_LEAD_SECONDS = 10;

export function preparePlayChart(maidata: string, difficulty: ChartDifficulty) {
  const chart = parseSimaiChart(normalizeChartMaidata(maidata).text, difficulty, { maxNotes: 100_000, maxDurationMs: MAX_RUN_SECONDS * 1000 });
  const timing = chartTiming(chart);
  const notes = buildPlayables(chart, timing);
  let lastNoteEnd = -Infinity;
  for (const note of notes) {
    const end = playableEnd(note);
    if (!Number.isFinite(end) || note.time < -MAX_CHART_LEAD_SECONDS || end > MAX_RUN_SECONDS)
      throw new Error("Chart timing exceeds play limits");
    lastNoteEnd = Math.max(lastNoteEnd, end);
  }
  if (!notes.length) throw new Error("Chart has no scoreable notes");
  return { chart, timing, notes, lastNoteEnd, timeline: TimingTimeline.fromChart(chart) };
}

export function applyPlayRun(source: ReturnType<typeof preparePlayChart>, run: NormalizedPlayRunOptions): ReturnType<typeof preparePlayChart> {
  const chart = customizeRunChart(source.chart, source.notes, run);
  if (chart === source.chart) return source;
  const notes = buildPlayables(chart, source.timing);
  const lastNoteEnd = notes.reduce((last, note) => Math.max(last, playableEnd(note)), -Infinity);
  return { ...source, chart, notes, lastNoteEnd };
}

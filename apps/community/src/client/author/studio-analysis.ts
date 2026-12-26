import { ParseLimitError, parseSimaiChart, type SimaiStatement } from "@lxns-network/maimai-chart-engine/parser";
import { TimingTimeline } from "@lxns-network/maimai-chart-engine/timing";
import type { ChartDifficulty } from "@/shared/charts";
import { normalizeChartMaidataWithMap } from "@/shared/charts-maidata";
import type { AnalysisDiagnostic } from "./analysis";

type Chart = ReturnType<typeof parseSimaiChart>;
export type StudioDiagnostic = AnalysisDiagnostic & { difficulty?: ChartDifficulty };
export type StudioCell = {
  /** UTF-16 range in the original textarea, including the comma if present. */
  start: number;
  end: number;
  /** Song time may be negative. Only chartSeconds includes the engine's four-beat lead-in. */
  seconds: number;
  chartSeconds: number;
  beat: number;
  bpm: number;
  divisor: number;
};
export type StudioTrack = {
  difficulty: ChartDifficulty;
  level: string;
  start: number;
  end: number;
  chart: Chart | null;
  cells: StudioCell[];
  noteCount: number;
  durationMs: number;
};
export type StudioAnalysis = {
  title: string;
  artist: string;
  legacy: boolean;
  difficulties: StudioTrack[];
  diagnostics: StudioDiagnostic[];
};

// The editor retains all tracks at once, so bound the aggregate size of its worker response.
const MAX_BYTES = 1_048_576;
const MAX_CELLS = 50_000;
const MAX_NOTES = 100_000;
const MAX_DURATION_MS = 3_600_000;
const positive = (value: string) => /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)) && Number(value) > 0;

type Section = { difficulty: ChartDifficulty; start: number; end: number };

/** Resolve all diagnostics in one pass. Textareas use UTF-16, human-readable columns count code points. */
function locate(source: string, diagnostics: StudioDiagnostic[]) {
  const located = diagnostics.filter(item => item.offset !== undefined).sort((a, b) => a.offset! - b.offset!);
  let offset = 0, line = 1, column = 1;
  for (const item of located) {
    while (offset < item.offset!) {
      const char = source[offset];
      if (char === "\r" || char === "\n") {
        if (char === "\r" && source[offset + 1] === "\n") offset++;
        line++;
        column = 1;
      } else {
        if (source.codePointAt(offset)! > 0xffff) offset++;
        column++;
      }
      offset++;
    }
    item.line = line;
    item.column = column;
  }
}

/** Include trailing rests and long slide tails. Holds already have separate end events. */
function durationMs(chart: Chart, cells: StudioCell[]) {
  let end = (cells.at(-1)?.chartSeconds ?? 240 / chart.bpm) * 1000;
  for (const note of chart.notes) {
    end = Math.max(end, note.timingMs);
    if (note.type !== "slide") continue;
    for (let i = 0; i < (note.allDurationMs?.length ?? 1); i++) {
      end = Math.max(end, note.timingMs + (note.allDelayMs?.[i] ?? note.delayMs ?? 0)
        + (note.allDurationMs?.[i] ?? note.durationMs ?? 0));
    }
  }
  // The player restarts when seeking to the exact endpoint. Allow playback from the last cell.
  return Math.min(MAX_DURATION_MS, Math.ceil(end) + 500);
}

/** Advisory only. Import and publication still validate the packed file independently. */
export function analyzeStudio(source: string): StudioAnalysis {
  const diagnostics: StudioDiagnostic[] = [];
  const result: StudioAnalysis = { title: "", artist: "", legacy: false, difficulties: [], diagnostics };
  if (source.length > MAX_BYTES || new TextEncoder().encode(source).length > MAX_BYTES) {
    diagnostics.push({ code: "CHART_ASSET_TOO_LARGE" });
    return result;
  }
  // Avoid allocating a line map for a megabyte of line breaks.
  let lines = 0;
  for (const match of source.matchAll(/\r\n?|\n/g)) {
    if (++lines > MAX_CELLS) {
      diagnostics.push({ code: "CHART_COMPLEXITY_EXCEEDED", offset: match.index + match[0].length, line: lines + 1, column: 1 });
      return result;
    }
  }
  const { text, offsets, legacy } = normalizeChartMaidataWithMap(source);
  result.legacy = legacy;
  const report = (code: string, index: number, difficulty?: ChartDifficulty) => {
    if (diagnostics.length >= 64) return;
    if (diagnostics.length === 63 || code === "WARNINGS_TRUNCATED") {
      diagnostics.push({ code: "WARNINGS_TRUNCATED" });
      return;
    }
    const offset = offsets[index];
    diagnostics.push({ code, difficulty, offset: offset >= 0 ? offset : source.length });
  };

  const fields = new Map<string, string>();
  const sections = new Map<ChartDifficulty, Section>();
  let active: Section | undefined;
  let invalidClock = false;
  for (const header of text.matchAll(/^&([^=\n]*)(?:=([^\n]*))?$/gm)) {
    if (active) active.end = header.index;
    active = undefined;
    const key = header[1], value = header[2]?.trim();
    if (!key || /\s/.test(key) || value === undefined) {
      report("CHART_METADATA_INVALID", header.index);
      continue;
    }
    if (fields.has(key)) report(key.startsWith("inote_") ? "CHART_DIFFICULTY_INVALID" : "CHART_METADATA_INVALID", header.index);
    fields.set(key, value);
    if (/^(inote|lv)_/.test(key) && !/^(inote|lv)_[1-7]$/.test(key)) {
      report("CHART_DIFFICULTY_INVALID", header.index);
    } else if (key.startsWith("inote_")) {
      const difficulty = Number(key.slice(6)) as ChartDifficulty;
      active = { difficulty, start: header.index + key.length + 2, end: text.length };
      sections.set(difficulty, active);
    } else if ((key === "bpm" && !positive(value)) ||
      (key === "first" && (!value || !Number.isFinite(Number(value)) || Math.abs(Number(value)) > 3600))) {
      invalidClock = true;
      report("CHART_METADATA_INVALID", header.index);
    }
  }
  result.title = fields.get("title") ?? "";
  result.artist = fields.get("artist") ?? "";
  let remainingCells = MAX_CELLS, remainingNotes = MAX_NOTES;
  let hasBody = false;
  for (const section of sections.values()) {
    const { difficulty, start, end } = section;
    const track: StudioTrack = {
      difficulty, level: fields.get(`lv_${difficulty}`) ?? "",
      start: legacy ? (offsets[start] ?? source.length) : offsets[start - 1] + 1,
      end: end < text.length ? offsets[end - 1] : source.length,
      chart: null, cells: [], noteCount: 0, durationMs: 0,
    };
    result.difficulties.push(track);
    const body = text.slice(start, end);
    if (!body.trim()) continue;
    hasBody = true;
    if (invalidClock) continue;
    // Match the server's timing checks before its tolerant parser turns e.g. (0) into a limit error.
    let invalid = false;
    for (const token of body.matchAll(/\(([^()]*)\)|\{([^{}]*)\}|\[([^[\]]*)\]/g)) {
      const timing = token[3];
      if (timing === undefined ? positive(token[1] ?? token[2])
        : !timing.includes(":") || timing.split(":", 1)[0].split("#").every(positive)) continue;
      report("CHART_METADATA_INVALID", start + token.index, difficulty);
      invalid = true;
    }
    if (invalid) continue;
    const points: SimaiStatement[] = [];
    let unsupported = false;
    try {
      const chart = parseSimaiChart(text, difficulty, {
        maxNotes: remainingNotes, maxDurationMs: MAX_DURATION_MS,
        onStatement(point) {
          if (--remainingCells < 0) throw new ParseLimitError();
          points.push(point);
        },
        onDiagnostic(warning) {
          unsupported = true;
          report(warning.code, warning.sourceStart ?? points.at(-1)?.sourceStart ?? start, difficulty);
        },
      });
      remainingNotes -= chart.notes.length;
      // When the first inline tempo occurs after beat zero, the parser uses it for the
      // lead-in but uses &bpm for note timestamps before the change. Restore that event.
      const initialBpm = Number(fields.get("bpm"));
      if (initialBpm && chart.bpmEvents[1]?.timing > 4) {
        chart.bpmEvents.splice(1, 0, { timing: 4, bpm: initialBpm });
      }
      const timeline = TimingTimeline.fromChart(chart);
      const leadIn = timeline.msFromBeat(4) / 1000;
      for (const point of points) {
        if (point.sourceStart === undefined || point.sourceEnd === undefined) continue;
        const first = offsets[point.sourceStart];
        const last = offsets[text[point.sourceEnd] === "," ? point.sourceEnd : point.sourceEnd - 1];
        if (first < 0 || last < first) continue;
        const chartSeconds = timeline.msFromBeat(point.beat) / 1000;
        track.cells.push({
          start: first, end: last + 1, chartSeconds,
          seconds: chartSeconds - leadIn + (chart.firstMs ?? 0) / 1000,
          beat: point.beat - 4, bpm: timeline.bpmAtBeat(point.beat), divisor: timeline.divisorAtBeat(point.beat),
        });
      }
      // Keep the source jumps on errors but never render a misleading partial chart.
      if (!unsupported) {
        track.chart = chart;
        track.noteCount = chart.notes.length;
        track.durationMs = durationMs(chart, track.cells);
      }
    } catch (error) {
      report(error instanceof ParseLimitError ? "CHART_COMPLEXITY_EXCEEDED" : "PREVIEW_UNSUPPORTED",
        points.at(-1)?.sourceStart ?? start, difficulty);
    }
  }
  if (!hasBody && !diagnostics.length) {
    const track = result.difficulties[0];
    diagnostics.push({ code: "EMPTY_DIFFICULTY", difficulty: track?.difficulty, offset: track?.start ?? source.length });
  }
  locate(source, diagnostics);
  return result;
}

export function trackAtOffset(analysis: StudioAnalysis, offset: number) {
  return analysis.difficulties.find(track => track.start <= offset && offset <= track.end);
}

function lowerBound(cells: StudioCell[], before: (cell: StudioCell) => boolean) {
  let low = 0, high = cells.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (before(cells[mid])) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function cellAtOffset(track: StudioTrack, offset: number): StudioCell | undefined {
  if (offset < track.start || offset > track.end) return;
  return track.cells[lowerBound(track.cells, cell => cell.end <= offset)] ?? track.cells.at(-1);
}

export function cellAtTime(track: StudioTrack, seconds: number): StudioCell | undefined {
  return track.cells[lowerBound(track.cells, cell => cell.seconds <= seconds) - 1];
}

export function cellAtChartTime(track: StudioTrack, chartSeconds: number): StudioCell | undefined {
  return track.cells[lowerBound(track.cells, cell => cell.chartSeconds <= chartSeconds) - 1];
}

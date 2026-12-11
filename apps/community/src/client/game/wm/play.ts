/**
 * The playable view of a chart.
 *
 * The engine renders straight from its own `Chart`, so gameplay must judge the *same* note objects
 * — that identity is what lets a judged note disappear from the field. Each `Playable` is therefore
 * a thin gameplay record pointing back at the engine note it came from.
 */
import type {
  Chart as MceChart,
  HoldEndNote,
  HoldStartNote,
  Note as MceNote,
  SlideNote,
  SlideSegment,
  TapNote,
  TouchHoldStartNote,
  TouchNote,
} from '../../../../../../packages/maimai-chart-engine/src/types';
import type { NormalizedPlayRunOptions } from '../play-run-options';
import type { Area } from './areas';

export type Kind = 'tap' | 'hold' | 'slide-head' | 'slide' | 'touch' | 'touch-hold';

export interface Playable {
  /** The engine note this belongs to — render state is keyed on it. */
  src: MceNote;
  kind: Kind;
  /** Audio time in seconds (engine lead-in removed, `&first` applied). */
  time: number;
  /** Outer button 1-8; 0 for sensor notes. */
  button: number;
  area?: Area;
  duration?: number;
  /** Zero-based index in the source slide's parallel tracks (body playables only). */
  slidePathIndex?: number;
  slideSegs?: SlideSegment[];
  slideDelay?: number;
  slideDur?: number;
  isBreak: boolean;
  isEx: boolean;
  isEach: boolean;
}

export interface Timing {
  /** The engine prepends one 4/4 measure before the chart body. */
  leadInMs: number;
  firstMs: number;
  toSec(ms: number): number;
  toMs(sec: number): number;
}

export function chartTiming(chart: MceChart): Timing {
  const leadInMs = (60000 * 4) / chart.bpm;
  const firstMs = chart.firstMs ?? 0;
  return {
    leadInMs,
    firstMs,
    toSec: (ms) => (ms - leadInMs + firstMs) / 1000,
    toMs: (sec) => sec * 1000 - firstMs + leadInMs,
  };
}

/** Notes within this many seconds of each other count as EACH. */
export const EACH_EPS = 0.002;

export function buildPlayables(chart: MceChart, timing: Timing): Playable[] {
  /* hold ends only exist to close their start note */
  const holdEndMs = new Map<string, number>();
  for (const n of chart.notes) {
    if (n.type === 'hold-end' || n.type === 'hold-end-simultaneous' || n.type === 'touch-hold-end') {
      const end = n as HoldEndNote;
      holdEndMs.set(`${n.position}@${end.holdStartTiming.toFixed(4)}`, n.timingMs);
    }
  }
  const holdSeconds = (n: HoldStartNote | TouchHoldStartNote): number => {
    const end = holdEndMs.get(`${n.position}@${n.timing.toFixed(4)}`);
    if (end !== undefined) return Math.max(0, (end - n.timingMs) / 1000);
    return Math.max(0, (n.duration * 60) / n.bpm);
  };

  const out: Playable[] = [];
  const base = (src: MceNote, kind: Kind, extra: Partial<Playable> = {}): Playable => ({
    src, kind, time: timing.toSec(src.timingMs), button: 0,
    isBreak: false, isEx: false, isEach: false, ...extra,
  });

  for (const n of chart.notes) {
    switch (n.type) {
      case 'tap':
      case 'break':
      case 'simultaneous': {
        const t = n as TapNote;
        out.push(base(n, 'tap', { button: t.position, isBreak: t.type === 'break', isEx: !!t.isEx }));
        break;
      }
      case 'hold-start':
      case 'hold-start-simultaneous': {
        const h = n as HoldStartNote;
        out.push(base(n, 'hold', {
          button: h.position, isBreak: !!h.isBreakHold, isEx: !!h.isEx, duration: holdSeconds(h),
        }));
        break;
      }
      case 'slide': {
        const s = n as SlideNote;
        const paths = s.allSlideSegments ?? [s.slideSegments];
        /* the star head is its own note in maimai; a headless slide simply has none */
        if (!s.isHeadless) {
          out.push(base(n, 'slide-head', { button: s.position, isBreak: !!s.isStartBreak, isEx: !!s.isEx }));
        }
        /* Parallel tracks share the original source (and one head), but settle independently. */
        for (const [index, segments] of paths.entries()) {
          out.push(base(n, 'slide', {
            button: s.position,
            /* `1b-5` breaks the star, `1-5b` breaks the track — separate notes, separate flags */
            isBreak: !!s.allSlideBreaks?.[index],
            isEx: !!s.isEx,
            slidePathIndex: index,
            slideSegs: segments,
            slideDelay: (s.allDelayMs?.[index] ?? s.delayMs ?? 0) / 1000,
            slideDur: (s.allDurationMs?.[index] ?? s.durationMs) / 1000,
          }));
        }
        break;
      }
      case 'touch': {
        const t = n as TouchNote;
        out.push(base(n, 'touch', { area: t.position as Area }));
        break;
      }
      case 'touch-hold-start': {
        const t = n as TouchHoldStartNote;
        out.push(base(n, 'touch-hold', { area: t.position as Area, duration: holdSeconds(t) }));
        break;
      }
    }
  }

  out.sort((a, b) => a.time - b.time);
  markEach(out);
  return out;
}

export function playableEnd(note: Playable): number {
  return note.time + (note.duration ?? 0) + (note.slideDelay ?? 0) + (note.slideDur ?? 0);
}

/** Filter/modify the render chart as well as the scoreable notes, keeping source identity shared. */
export function customizeRunChart(chart: MceChart, notes: readonly Playable[], run: NormalizedPlayRunOptions): MceChart {
  const { startSec, endSec, mods } = run;
  const segment = startSec > 0 || endSec !== undefined;
  if (!segment && !mods.allBreak && !mods.allEx && mods.slideHeads && mods.slideTracks) return chart;

  const kept = new Map<MceNote, { head: boolean; tracks: number[] }>();
  for (const note of notes) {
    if (segment && note.time < startSec) continue;
    if (endSec !== undefined && (note.time >= endSec || playableEnd(note) > endSec)) continue;
    if ((note.kind === 'slide-head' && !mods.slideHeads) || (note.kind === 'slide' && !mods.slideTracks)) continue;
    let source = kept.get(note.src);
    if (!source) {
      source = { head: false, tracks: [] };
      kept.set(note.src, source);
    }
    if (note.kind === 'slide') source.tracks.push(note.slidePathIndex ?? 0);
    else source.head = true;
  }

  const holdKeys = new Set<string>();
  for (const note of kept.keys()) {
    if (note.type === 'hold-start' || note.type === 'hold-start-simultaneous' || note.type === 'touch-hold-start') {
      holdKeys.add(`${note.position}@${note.timing.toFixed(4)}`);
    }
  }
  const next: MceNote[] = [];
  for (const note of chart.notes) {
    switch (note.type) {
      case 'hold-end':
      case 'hold-end-simultaneous':
      case 'touch-hold-end':
        if (holdKeys.has(`${note.position}@${note.holdStartTiming.toFixed(4)}`)) {
          next.push(note.type === 'touch-hold-end' ? note : { ...note, isBreakHold: mods.allBreak || note.isBreakHold, isEx: mods.allEx || note.isEx });
        }
        continue;
    }
    const source = kept.get(note);
    if (!source) continue;
    switch (note.type) {
      case 'tap':
      case 'break':
      case 'simultaneous':
        next.push({ ...note, type: mods.allBreak ? 'break' : note.type, isEx: mods.allEx || note.isEx });
        break;
      case 'hold-start':
      case 'hold-start-simultaneous':
        next.push({ ...note, isBreakHold: mods.allBreak || note.isBreakHold, isEx: mods.allEx || note.isEx });
        break;
      case 'slide':
        next.push(customizeSlide(note, source, mods));
        break;
      default:
        next.push(note); // Touch types have no corresponding Break/EX chart or renderer flags.
    }
  }
  return { ...chart, notes: next };
}

function customizeSlide(note: SlideNote, { head, tracks }: { head: boolean; tracks: number[] }, mods: NormalizedPlayRunOptions['mods']): SlideNote {
  const paths = tracks.map(i => note.allSlideSegments?.[i] ?? note.slideSegments);
  const durations = tracks.map(i => note.allDurations?.[i] ?? note.duration);
  const durationMs = tracks.map(i => note.allDurationMs?.[i] ?? note.durationMs);
  const delays = tracks.map(i => note.allDelayMs?.[i] ?? note.delayMs ?? 0);
  const lengths = tracks.map(i => note.allCustomLengths ? note.allCustomLengths[i] ?? null : note.customLength ?? null);
  return {
    ...note,
    isHeadless: !head,
    isStartBreak: head && (mods.allBreak || note.isStartBreak),
    isEx: mods.allEx || note.isEx,
    isSplitSlide: tracks.length > 1,
    duration: durations[0] ?? 0,
    durationMs: durationMs[0] ?? 0,
    delayMs: delays[0] ?? 0,
    slideSegments: paths[0] ?? [],
    customLength: lengths[0] ?? null,
    allSlideSegments: paths,
    allDurations: durations,
    allDurationMs: durationMs,
    allDelayMs: delays,
    allCustomLengths: lengths,
    allSlideBreaks: tracks.map(i => mods.allBreak || !!note.allSlideBreaks?.[i]),
  };
}

/**
 * EACH is simultaneity, which the parser folds into the note type and drops for BREAKs — derive it
 * from the timestamps instead. A slide's own head and track share a timestamp and are not an EACH.
 */
function markEach(all: Playable[]) {
  let i = 0;
  while (i < all.length) {
    let j = i + 1;
    while (j < all.length && all[j].time - all[i].time <= EACH_EPS) j++;
    const distinct = new Set<MceNote>();
    for (let k = i; k < j; k++) distinct.add(all[k].src);
    if (distinct.size >= 2) for (let k = i; k < j; k++) all[k].isEach = true;
    i = j;
  }
}

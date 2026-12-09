import type { Kind } from './play';
import type { Judgment } from './types';

export interface TimingSummary {
  count: number;
  fast: number;
  late: number;
  onTime: number;
  avgMs: number | null;
  stdDevMs: number | null;
}

export interface TimingHistogram {
  minMs: number;
  maxMs: number;
  bins: number[];
  underflow: number;
  overflow: number;
  count: number;
}

export const TIMING_HIST_MIN_MS: number = -150;
export const TIMING_HIST_MAX_MS: number = 150;
export const TIMING_HIST_BINS: number = 72;

const KINDS = ['tap', 'hold', 'slide-head', 'slide', 'touch', 'touch-hold'] as const;

interface HistogramAccumulator {
  bins: number[];
  underflow: number;
  overflow: number;
}

function emptyHistogram(): HistogramAccumulator {
  return { bins: Array<number>(TIMING_HIST_BINS).fill(0), underflow: 0, overflow: 0 };
}

/** Called only for in-range samples; both endpoints are included. */
function binIndex(deltaSec: number): number {
  let lo = 0;
  let hi = TIMING_HIST_BINS;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    // Integer-first rational edges avoid cancellation. Allow only conversion-scale
    // rounding at nonzero edges (whether supplied in seconds or converted from ms).
    // At zero the tolerance is zero, preserving even negative subnormal offsets.
    const edgeSec = (TIMING_HIST_MIN_MS * TIMING_HIST_BINS
      + mid * (TIMING_HIST_MAX_MS - TIMING_HIST_MIN_MS)) / (TIMING_HIST_BINS * 1000);
    const roundingSlop = Math.abs(edgeSec) * Number.EPSILON * 2;
    if (deltaSec < edgeSec && edgeSec - deltaSec > roundingSlop) hi = mid;
    else lo = mid;
  }
  return lo;
}

interface Accumulator {
  count: number;
  fast: number;
  late: number;
  onTime: number;
  meanMs: number;
  /** Sum of squared distances from the running mean, in ms². */
  m2: number;
}

function empty(): Accumulator {
  return { count: 0, fast: 0, late: 0, onTime: 0, meanMs: 0, m2: 0 };
}

function summarize(a: Accumulator): TimingSummary {
  return {
    count: a.count,
    fast: a.fast,
    late: a.late,
    onTime: a.onTime,
    avgMs: a.count === 0 ? null : a.meanMs,
    stdDevMs: a.count < 2 ? null : Math.sqrt(Math.max(0, a.m2 / a.count)),
  };
}

/**
 * Headless sampled timing (including CP), NOT arcade scoring FAST/LATE counts.
 * Negative offsets are early, positive offsets late; both signed zeros are on time.
 * Keeps six online accumulators and six fixed-size histograms, never individual samples.
 */
export class TimingStatistics {
  private readonly groups: Record<Kind, Accumulator> = {
    tap: empty(), hold: empty(), 'slide-head': empty(),
    slide: empty(), touch: empty(), 'touch-hold': empty(),
  };

  private readonly histograms: Record<Kind, HistogramAccumulator> = {
    tap: emptyHistogram(), hold: emptyHistogram(), 'slide-head': emptyHistogram(),
    slide: emptyHistogram(), touch: emptyHistogram(), 'touch-hold': emptyHistogram(),
  };

  record(kind: Kind, deltaSec: number, judgment: Judgment): void {
    if (judgment === 'miss' || !Number.isFinite(deltaSec)) return;
    const ms = deltaSec * 1000;
    if (!Number.isFinite(ms)) return;
    const histogram = this.histograms[kind];
    if (ms < TIMING_HIST_MIN_MS) histogram.underflow++;
    else if (ms > TIMING_HIST_MAX_MS) histogram.overflow++;
    else histogram.bins[binIndex(deltaSec)]++;

    const a = this.groups[kind];
    a.count++;
    if (deltaSec < 0) a.fast++;
    else if (deltaSec > 0) a.late++;
    else a.onTime++;

    // Welford's update avoids subtracting two large sums of squares.
    const delta = ms - a.meanMs;
    a.meanMs += delta / a.count;
    a.m2 += delta * (ms - a.meanMs);
  }

  /** Omitted kinds selects all; an empty list selects none. Duplicate kinds count once. */
  summary(kinds: readonly Kind[] = KINDS): TimingSummary {
    const total = empty();
    for (const kind of new Set(kinds)) {
      const group = this.groups[kind];
      if (group.count === 0) continue;
      if (total.count === 0) {
        Object.assign(total, group);
        continue;
      }
      // Parallel Welford merge includes both within- and between-group variance.
      const count = total.count + group.count;
      const delta = group.meanMs - total.meanMs;
      total.m2 += group.m2 + delta * delta * total.count * (group.count / count);
      total.meanMs += delta * (group.count / count);
      total.count = count;
      total.fast += group.fast;
      total.late += group.late;
      total.onTime += group.onTime;
    }
    return summarize(total);
  }

  /**
   * Fresh snapshot: [-150, +150] ms, 72 left-closed/right-open bins, except the
   * last bin includes +150. Out-of-range samples count only as under/overflow.
   * Omitted kinds selects all; [] selects none; duplicates count once.
   */
  histogram(kinds: readonly Kind[] = KINDS): TimingHistogram {
    const total: TimingHistogram = {
      minMs: TIMING_HIST_MIN_MS,
      maxMs: TIMING_HIST_MAX_MS,
      ...emptyHistogram(),
      count: 0,
    };
    for (const kind of new Set(kinds)) {
      const group = this.histograms[kind];
      for (let i = 0; i < TIMING_HIST_BINS; i++) total.bins[i] += group.bins[i];
      total.underflow += group.underflow;
      total.overflow += group.overflow;
      total.count += this.groups[kind].count;
    }
    return total;
  }

  /** Fresh outer object and fresh summaries; callers cannot modify the accumulators. */
  byKind(): Record<Kind, TimingSummary> {
    return {
      tap: summarize(this.groups.tap),
      hold: summarize(this.groups.hold),
      'slide-head': summarize(this.groups['slide-head']),
      slide: summarize(this.groups.slide),
      touch: summarize(this.groups.touch),
      'touch-hold': summarize(this.groups['touch-hold']),
    };
  }
}

/**
 * Judgment and scoring constants.
 *
 * Windows are asymmetric in the arcade around the central frame; they are collapsed here into a
 * magnitude window per grade, which is what an input-timestamp comparison can honour. Slide windows
 * are far wider than a tap's because a slide is judged when its trace finishes, not when it starts.
 */
import type { Judgment } from './types';

export const WIN: Record<Judgment, number> = {
  critical: 0.0167, perfect: 0.033, great: 0.067, good: 0.117, miss: 0.15,
};
export const WIN_TOUCH: Record<Judgment, number> = {
  critical: 0.033, perfect: 0.067, great: 0.1, good: 0.133, miss: 0.167,
};
export const SLIDE_WIN: Record<Judgment, number> = {
  critical: 0.1, perfect: 0.2, great: 0.3, good: 0.4, miss: 0.5,
};

const RANK: Judgment[] = ['critical', 'perfect', 'great', 'good'];

/** Drop a grade by `steps`, floored at `good`. */
export function downgrade(judgment: Judgment, steps: number): Judgment {
  const i = RANK.indexOf(judgment);
  return i < 0 ? judgment : RANK[Math.min(RANK.length - 1, i + steps)];
}

/** Grade an absolute timing error against a window table. */
export function grade(absDelta: number, win: Record<Judgment, number>): Judgment {
  return absDelta <= win.critical ? 'critical'
    : absDelta <= win.perfect ? 'perfect'
      : absDelta <= win.great ? 'great'
        : absDelta <= win.good ? 'good'
          : 'miss';
}

/* ── Achievement weighting (AstroDX weighting) ── */

/** Share of a note's weight earned by each grade. */
export const PT: Record<Judgment, number> = { critical: 1, perfect: 1, great: 0.8, good: 0.5, miss: 0 };

/** DX score contribution per grade. */
export const DX: Record<Judgment, number> = { critical: 3, perfect: 2, great: 1, good: 0, miss: 0 };

/**
 * How many tap-units a note is worth. A slide track counts triple because it is the hardest thing
 * on the panel to trace; its star head is a plain tap.
 */
export const NW: Record<string, number> = {
  tap: 1, hold: 2, slide: 3, 'slide-head': 1, touch: 1, 'touch-hold': 2, break: 5,
};

/** Break bonus per grade; `perfect` splits further on how close the hit was. */
export const BRK_EX: Record<Judgment, number | null> = {
  critical: 1, perfect: null, great: 0.4, good: 0.3, miss: 0,
};

/** Extra break points earned by a `perfect` break, by absolute error. */
export function breakExtra(judgment: Judgment, absDelta: number): number {
  if (judgment === 'perfect') return absDelta <= 0.033335 ? 0.75 : 0.5;
  return BRK_EX[judgment] ?? 0;
}

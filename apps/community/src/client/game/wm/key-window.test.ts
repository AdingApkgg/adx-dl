// Adapted from AdingApkgg/wm c2ed50ac64ffde31179e2980847643044d5b4148 (MIT).
import { describe, expect, test } from 'bun:test';
import type { Chart as MceChart, Note as MceNote } from '../../../../../../packages/maimai-chart-engine/src/types';
import { buildPlayables, chartTiming } from './play';
import { WIN } from './scoring';
import { JudgeSession } from './session';
import type { Area } from './areas';
import type { Layout } from './slide';

/*
 * Key notes — taps, hold heads, slide heads — are graded the way MajdataPlay grades them
 * (`NoteDrop.Judge`): seven tiers inside 150 ms on either side, of which the arcade's Perfect is
 * this game's critical, its second and third Perfect one grade, its three Greats one grade, and
 * its Good the last. A press inside the window is never a miss: a note is missed by its clock
 * running out, not by a hand that came down on it (`TapDrop.TooLateCheck`, then `Check`).
 */

const LAYOUT: Layout = { cx: 500, cy: 500, radius: 400 };
const STEP = 1 / 60;
const chart = (notes: Partial<MceNote>[]) =>
  ({ bpm: 120, firstMs: 0, notes, timingEvents: [] }) as unknown as MceChart;
const tap = (beat: number, button: number): Partial<MceNote> =>
  ({ type: 'tap', position: button, timingMs: beat * 500, timing: beat } as Partial<MceNote>);
const hold = (beat: number, button: number, beats = 1): Partial<MceNote> =>
  ({ type: 'hold-start', position: button, timingMs: beat * 500, timing: beat, duration: beats, bpm: 120 } as Partial<MceNote>);
const slide = (beat: number, type: string, from: number, to: number, durMs: number): Partial<MceNote> =>
  ({ type: 'slide', timingMs: beat * 500, timing: beat, position: from, slideSegments: [{ type, startPos: from, endPos: to }],
    durationMs: durMs, allSlideSegments: [[{ type, startPos: from, endPos: to }]], allDurationMs: [durMs], allDelayMs: [0] } as unknown as Partial<MceNote>);

type Seen = { button: number | null; area: Area | null; kind: string; j: string; early: boolean };

/**
 * A hand on real keys: `down(b, at)` puts key `b` down from `at` on and `up(b, at)` lets it go.
 * One key press is what `InputManager` makes of it: the button, and its two inner sensors.
 */
const judge = (notes: Partial<MceNote>[]) => {
  const c = chart(notes);
  const s = new JudgeSession(
    buildPlayables(c, chartTiming(c)),
    {
      layout: () => LAYOUT,
      input: {
        isHeld: (b) => !!keys.get(b),
        isAreaHeld: (pad) => [...keys.keys()].some((b) => pad === `A${b}` || pad === `B${b}`),
      },
      hooks: { onJudgment: (n, j, early) => { seen.push({ button: n.button ?? null, area: n.area ?? null, kind: n.kind, j, early }); } },
    },
    2,
  );
  const keys = new Map<number, true>();
  const seen: Seen[] = [];
  let now = 0;
  /** Runs the frames after the clock's position up to and including `to`. */
  const through = (to: number) => {
    for (let k = Math.round(now / STEP) + 1; k <= Math.round(to / STEP); k++) { now = k * STEP; s.advance(now, STEP); }
  };
  through(0);
  return {
    s, seen, through,
    graded: () => seen.map((x) => `${x.button}:${x.j}${x.early ? '(early)' : ''}`),
    down: (b: number, at: number) => { through(at); keys.set(b, true); s.pressButton(b, at); s.pressArea(`A${b}` as Area, at); s.pressArea(`B${b}` as Area, at); },
    up: (b: number, at: number) => { through(at); keys.delete(b); },
  };
};

describe('the key windows', () => {
  test('are the arcade seven tiers in four grades, closed at 150 ms', () => {
    expect(WIN).toEqual({ critical: 0.0167, perfect: 0.05, great: 0.1, good: 0.15, miss: 0.15 });
    // A press is graded off the distance that was compared with `miss`: that it is never a miss
    // rests on Good reaching as far as the window. Retuning Good alone would bring press misses back.
    expect(WIN.good).toBe(WIN.miss);
  });

  test.each([
    [0, 'critical'], [0.016, 'critical'], [0.017, 'perfect'], [0.04, 'perfect'], [0.049, 'perfect'],
    [0.051, 'great'], [0.08, 'great'], [0.099, 'great'], [0.101, 'good'], [0.117, 'good'], [0.13, 'good'], [0.149, 'good'],
  ])('grade a tap %s s from its time as %s, late or early', (offset, j) => {
    for (const sign of [1, -1]) {
      const { s, down, graded } = judge([tap(8, 1)]);
      const t0 = s.noteAt(0)!.time;
      down(1, t0 + sign * offset);
      const early = sign < 0 && offset > 0;
      expect(graded(), `offset ${sign * offset}`).toEqual([`1:${j}${early ? '(early)' : ''}`]);
    }
  });

  test('are on hold heads and slide heads too', () => {
    const h = judge([hold(8, 1)]);
    h.down(1, h.s.noteAt(0)!.time + 0.13);
    h.through(h.s.noteAt(0)!.time + 0.5);
    expect(h.graded()).toEqual(['1:good']);
    const sl = judge([slide(8, '>', 1, 3, 250)]);
    sl.down(1, sl.s.noteAt(0)!.time + 0.13);
    expect(sl.graded().slice(0, 1)).toEqual(['1:good']);
  });
});

describe('a key press', () => {
  test('is never a miss by itself: 130 ms late is a good that keeps the combo', () => {
    const { s, down, graded, through } = judge([tap(7, 1), tap(8, 2), tap(9, 3)]);
    const t0 = s.noteAt(0)!.time;            // 1.5
    down(1, t0);
    down(2, s.noteAt(1)!.time + 0.13);
    down(3, s.noteAt(2)!.time + 0.13);
    through(s.noteAt(2)!.time + 0.13);
    expect(graded()).toEqual(['1:critical', '2:good', '3:good']);
    expect(s.counts).toMatchObject({ miss: 0, good: 2, critical: 1 });
    expect(s.bestCombo).toBe(3);
  });

  test('is never a miss by itself either way: 130 ms early is a good as well', () => {
    const { s, down, graded } = judge([tap(8, 1)]);
    down(1, s.noteAt(0)!.time - 0.13);
    expect(graded()).toEqual(['1:good(early)']);
    expect(s.counts).toMatchObject({ miss: 0, good: 1 });
  });

  test('reaches nothing more than 150 ms early, and leaves the note for the next press', () => {
    const { s, down, graded } = judge([tap(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0 - 0.16);
    expect(graded()).toEqual([]);
    down(1, t0);
    expect(graded()).toEqual(['1:critical']);
  });

  test('misses a note only when its clock runs out', () => {
    const { s, through, graded } = judge([tap(8, 1)]);
    through(s.noteAt(0)!.time + 0.16);
    expect(graded()).toEqual(['1:miss']);
    expect(s.counts.miss).toBe(1);
  });

  test('keeps a hold whole when a good head was held to the tail', () => {
    const { s, down, through, graded } = judge([hold(8, 1)]);
    down(1, s.noteAt(0)!.time + 0.13);
    through(s.noteAt(0)!.time + 0.5);
    expect(graded()).toEqual(['1:good']);
  });
});

describe('the queue on a key', () => {
  /* Each key is a queue (`NoteManager.IsCurrentNoteJudgeable`): a press goes to the earliest note
   * on that key still inside its window, never to a later one that happens to be nearer in time. */
  test('goes to the earliest note on the key, not to the nearest one', () => {
    const { s, down, through, graded } = judge([tap(8, 1), tap(8.6, 1), tap(10, 2)]);
    const [a, b] = [s.noteAt(0)!.time, s.noteAt(1)!.time];     // 2.0, 2.3
    down(1, a + 0.13);
    down(1, b);
    down(2, s.noteAt(2)!.time + 0.13);
    through(s.noteAt(2)!.time + 0.13);
    expect(graded()).toEqual(['1:good', '1:critical', '2:good']);
    expect(s.counts).toMatchObject({ miss: 0, good: 2, critical: 1 });
    expect(s.bestCombo).toBe(3);
  });

  test('goes to the earlier note even when a later one on the key is the nearer', () => {
    const { s, down, graded } = judge([tap(8, 1), tap(8.4, 1)]);
    const [a, b] = [s.noteAt(0)!.time, s.noteAt(1)!.time];     // 2.0, 2.2
    down(1, a + 0.14);                                          // 140 ms late for the first, 60 ms early for the second
    expect(graded()).toEqual(['1:good']);                       // the first takes it
    down(1, b);
    expect(graded()).toEqual(['1:good', '1:critical']);
    expect(s.counts.miss).toBe(0);
  });

  test('passes over a note already past its window', () => {
    const { s, down, through, graded } = judge([tap(8, 1), tap(8.6, 1)]);
    const [a, b] = [s.noteAt(0)!.time, s.noteAt(1)!.time];
    down(1, a + 0.16);
    down(1, b);
    through(b + 0.13);
    expect(graded()).toEqual(['1:miss', '1:good(early)']);
  });

  test('reaches nothing through the earliest note while it is still too far ahead', () => {
    const { s, down, graded } = judge([tap(8, 1), tap(8.6, 1)]);
    down(1, s.noteAt(0)!.time - 0.16);
    expect(graded()).toEqual([]);
  });

  test('takes the next note on the key once the one before it is judged', () => {
    const { s, down, graded } = judge([tap(8, 1), tap(8.6, 1)]);
    down(1, s.noteAt(0)!.time);
    down(1, s.noteAt(1)!.time);
    expect(graded()).toEqual(['1:critical', '1:critical']);
  });
});

describe('a slide under a key that is already down', () => {
  /* A slide is traced by the state of the sensors, not by new presses alone (`SlideBase.SensorCheck`
   * reads `GetSensorStatusInThisFrame`): a key a hold is holding down still carries the trace. */

  test('is carried through the key a hold began on before it started', () => {
    const { s, down, up, through, graded } = judge([hold(7, 2, 2), slide(8, '>', 1, 3, 250)]);
    down(2, s.noteAt(0)!.time);              // 1.5: the hold on key 2, left down
    const t0 = s.noteAt(1)!.time;            // 2.0
    down(1, t0);
    up(1, t0 + 0.06);
    down(3, t0 + 0.08);
    up(3, t0 + 0.14);
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:critical', '1:critical(early)', '2:critical']);
    expect(s.counts.miss).toBe(0);
    expect(s.bestCombo).toBe(3);
  });

  test('is carried through a held key two sensors into an arc', () => {
    const { s, down, up, through, graded } = judge([hold(7, 3, 2), slide(8, '>', 1, 5, 250)]);
    down(3, s.noteAt(0)!.time);
    const t0 = s.noteAt(1)!.time;
    down(1, t0);
    up(1, t0 + 0.06);
    down(2, t0 + 0.07);
    up(2, t0 + 0.13);
    down(4, t0 + 0.14);
    up(4, t0 + 0.2);
    down(5, t0 + 0.21);                     // the last key of the arc: 1, 2, 4, 5 are played, 3 is held
    up(5, t0 + 0.27);
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:critical', '1:critical(early)', '3:critical']);
    expect(s.counts.miss).toBe(0);
  });

  test('is carried through a held key on a straight slide', () => {
    const { s, down, up, through, graded } = judge([hold(7, 2, 2), slide(8, '-', 1, 3, 250)]);
    down(2, s.noteAt(0)!.time);
    const t0 = s.noteAt(1)!.time;
    down(1, t0);
    up(1, t0 + 0.06);
    down(3, t0 + 0.1);
    up(3, t0 + 0.16);
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:critical', '1:critical(early)', '2:critical']);
  });

  test('is finished by the held key when the last sensor of the trace is its own', () => {
    const { s, down, up, through, graded } = judge([hold(7, 3, 2), slide(8, '>', 1, 3, 250)]);
    down(3, s.noteAt(0)!.time);              // the hold on key 3, left down: 3 is the arc's last key
    const t0 = s.noteAt(1)!.time;
    down(1, t0);                             // 1 and 2 are swept; 3 is never pressed again
    up(1, t0 + 0.06);
    down(2, t0 + 0.08);
    up(2, t0 + 0.14);
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:critical', '1:critical(early)', '3:critical']);
    expect(s.counts.miss).toBe(0);
  });

  test('is not traced by a held key the trace has not reached: the sweep still has to be played', () => {
    const { s, down, through, graded } = judge([hold(7, 3, 2), slide(8, '>', 1, 5, 250)]);
    down(3, s.noteAt(0)!.time);
    through(s.noteAt(1)!.time + 1.2);
    expect(graded()).toEqual(['1:miss', '3:critical', '1:miss']);
  });
});

describe('a slide whose path has no end', () => {
  // `1>` with no end key parses to a slide without segments. Tracing it used to throw.
  const bare = { ...slide(8, '>', 1, 0, 250), slideSegments: [], allSlideSegments: [[]] } as Partial<MceNote>;
  const timeout = (s: JudgeSession) => s.noteAt(0)!.time + 0.25 + 0.5;   // its clock: delay, length, sweep

  test('throws neither as it comes on screen nor while a press lands on it', () => {
    const { s, down, through } = judge([bare]);
    const t0 = s.noteAt(0)!.time;
    expect(() => through(t0 - 0.1)).not.toThrow();   // it lives without any input
    expect(() => down(1, t0)).not.toThrow();         // its star is hit on time
    expect(() => down(2, t0 + 0.1)).not.toThrow();   // a press while it lives traces nothing
    expect(() => through(t0 + 1)).not.toThrow();
  });

  test('is missed by its clock and nothing else: it stays whole until its sweep, then is a miss', () => {
    const { s, down, through, graded } = judge([bare]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0);
    through(timeout(s) - 0.01);
    expect(graded()).toEqual(['1:critical']);        // the star only: the slide is still open
    through(timeout(s) + 0.02);
    expect(graded()).toEqual(['1:critical', '1:miss']);
  });
});

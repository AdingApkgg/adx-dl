// Adapted from AdingApkgg/wm c2ed50ac64ffde31179e2980847643044d5b4148 (MIT).
import { describe, expect, test } from 'bun:test';
import type { Chart as MceChart, Note as MceNote } from '../../../../../../packages/maimai-chart-engine/src/types';
import { type Area, padOf } from './areas';
import { buildPlayables, chartTiming } from './play';
import { gradeTouch, SLIDE_WIN, TOUCH_EARLY, WIN, WIN_TOUCH } from './scoring';
import { JudgeSession } from './session';
import { TouchGroup } from './touch-groups';
import type { Layout } from './slide';

const LAYOUT: Layout = { cx: 500, cy: 500, radius: 400 };
const STEP = 1 / 60;
const chart = (notes: Partial<MceNote>[]) =>
  ({ bpm: 120, firstMs: 0, notes, timingEvents: [] }) as unknown as MceChart;
const touch = (beat: number, position: string): Partial<MceNote> => ({
  type: 'touch', timingMs: beat * 500, timing: beat, position,
} as Partial<MceNote>);
const hold = (beat: number, position: string, beats = 1): Partial<MceNote> => ({
  type: 'touch-hold-start', position, timingMs: beat * 500, timing: beat, duration: beats, bpm: 120,
} as Partial<MceNote>);
const tap = (beat: number, position: number): Partial<MceNote> => ({
  type: 'tap', timingMs: beat * 500, timing: beat, position,
} as Partial<MceNote>);

type Seen = { pad: Area | null; j: string; early: boolean; absDelta: number };
const graded = (seen: Seen[]) => seen.map((x) => (x.pad ? `${x.pad}:${x.j}` : x.j));

/** `held` is what the player is holding right now; `seen` every settled note, in order. */
const judge = (notes: Partial<MceNote>[]) => {
  const c = chart(notes);
  const playables = buildPlayables(c, chartTiming(c));
  const held = new Set<Area>();
  const seen: Seen[] = [];
  const sounds: string[] = [];
  const s = new JudgeSession(
    playables,
    { layout: () => LAYOUT, input: { isHeld: () => false, isAreaHeld: (a) => held.has(padOf(a)) },
      hooks: {
        onJudgment: (n, j, early, absDelta) => { seen.push({ pad: n.area ? padOf(n.area) : null, j, early, absDelta }); },
        onSound: (k) => { sounds.push(k); },
      } },
    2,
  );
  s.advance(0, STEP);
  return { s, held, seen, sounds };
};

/** Steps the session through a hold body the way frames do, one frame past `to`. */
function through(s: JudgeSession, from: number, to: number) {
  const frames = Math.round((to - from) / STEP) + 1;
  for (let k = 1; k <= frames; k++) s.advance(from + k * STEP, STEP);
}

describe('the touch windows', () => {
  test('are the arcade ones: 150 ms early to 300 ms late, in four late tiers', () => {
    expect(WIN_TOUCH).toEqual({ critical: 0.15, perfect: 0.2, great: 0.25, good: 0.3, miss: 0.3 });
    expect(TOUCH_EARLY).toBe(0.15);
  });

  // MajdataPlay's later perfect tiers (175 and 200 ms) are one grade here, and so are its three
  // great tiers (216.7, 233.3 and 250 ms): wmai has four late grades, not seven.
  test.each([
    [-0.15, 'critical'], [-0.149, 'critical'], [0, 'critical'], [0.15, 'critical'],
    [0.1501, 'perfect'], [0.175, 'perfect'], [0.2, 'perfect'],
    [0.2001, 'great'], [0.2333, 'great'], [0.25, 'great'],
    [0.2501, 'good'], [0.3, 'good'],
  ] satisfies [number, NonNullable<ReturnType<typeof gradeTouch>>][])('grades a press %+ss from the note as %s', (delta, j) => {
    expect(gradeTouch(delta)).toBe(j);
  });

  test('reaches nothing earlier than 150 ms, and nothing at all later than 300 ms', () => {
    expect(gradeTouch(-0.1501)).toBeNull();
    expect(gradeTouch(-0.3)).toBeNull();
    expect(gradeTouch(0.3001)).toBe('miss');
  });
});

describe('a touch press', () => {
  test.each([
    [-0.149, 'critical', true], [0.12, 'critical', false], [0.19, 'perfect', false],
    [0.24, 'great', false], [0.29, 'good', false],
  ])('%+ss from the note is %s', (offset, j, early) => {
    const { s, seen, sounds } = judge([touch(8, 'B1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0 + offset);
    expect(seen).toEqual([{ pad: 'B1', j, early, absDelta: expect.closeTo(Math.abs(offset), 9) }]);
    expect(sounds).toEqual(['touch']);
    expect(s.timing.summary(['touch']).count).toBe(1);
  });

  test('reaches nothing more than 150 ms early, and the note is still there for an on-time press', () => {
    const { s, seen, sounds } = judge([touch(8, 'B1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0 - 0.16);
    expect(seen).toEqual([]);
    expect(sounds).toEqual([]);
    s.pressArea('B1' as Area, t0);
    expect(graded(seen)).toEqual(['B1:critical']);
  });

  test('reaches nothing more than 300 ms late: the note is swept, and the press leaves no trace', () => {
    const { s, seen, sounds } = judge([touch(8, 'B1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0 + 0.31);
    expect(seen).toEqual([]);
    expect(sounds).toEqual([]);
    s.advance(t0 + 0.31, STEP);
    expect(graded(seen)).toEqual(['B1:miss']);
    expect(s.timing.summary(['touch']).count).toBe(0);
  });

  test('a press on the last frame of the window that rounding turns into a miss is left for the sweep', () => {
    const { s, seen, sounds } = judge([touch(24.4, 'B1')]);
    const t0 = s.noteAt(0)!.time;           // 10.2: 24.4 beats, less the 2 s lead-in; +0.3 lands a hair above 0.3
    expect(t0).toBe(10.2);
    s.advance(t0 - 0.1, STEP);
    s.pressArea('B1' as Area, t0 + 0.3);
    expect(graded(seen)).toEqual([]);       // no press grades a touch: not by a rounding error either
    expect(sounds).toEqual([]);
    through(s, t0 + 0.3, t0 + 0.3 + STEP);
    expect(graded(seen)).toEqual(['B1:miss']);
  });

  test('leaves a note still too early to judge alone, and takes the earlier one, 290 ms into its window', () => {
    const { s, seen } = judge([touch(8.1, 'B1'), touch(9.02, 'B1')]);
    const t0 = s.noteAt(0)!.time;           // 2.05
    s.advance(t0 + 0.14, STEP);             // the second, at 2.51, is on screen by now
    s.pressArea('B1' as Area, t0 + 0.29);   // 290 ms after the first, 170 ms before the second
    expect(graded(seen)).toEqual(['B1:good']);
    expect(seen[0]!.absDelta).toBeCloseTo(0.29, 9);
  });

  test('goes to the earliest note on the sensor, as the cabinet takes them in order, not to the next one', () => {
    const { s, seen } = judge([touch(8, 'B1'), touch(8.6, 'B1')]);   // 2.0 and 2.3
    const t0 = s.noteAt(0)!.time;
    through(s, 0, t0 + 0.15);               // the second comes on screen 300 ms in
    s.pressArea('B1' as Area, t0 + 0.16);   // meant for the first: 160 ms late, and 140 ms before the second
    expect(graded(seen)).toEqual(['B1:perfect']);
    expect(seen[0]!.early).toBe(false);
    through(s, t0 + 0.16, t0 + 0.3);
    s.pressArea('B1' as Area, t0 + 0.3);    // the second, on time
    expect(graded(seen)).toEqual(['B1:perfect', 'B1:critical']);
    expect(s.counts.miss).toBe(0);
  });

  test('is not held back by a note already past its window', () => {
    const { s, seen } = judge([touch(8, 'B1'), touch(8.6, 'B1')]);
    const t0 = s.noteAt(0)!.time;
    through(s, 0, t0 + 0.28);
    s.pressArea('B1' as Area, t0 + 0.31);   // the first is due to be swept this frame; the second is 10 ms in
    expect(graded(seen)).toEqual(['B1:critical']);
    s.advance(t0 + 0.31, STEP);
    expect(graded(seen)).toEqual(['B1:critical', 'B1:miss']);
  });

  test('on an exact tie takes the earlier note, and leaves the later one', () => {
    const { s, seen } = judge([touch(7.75, 'B1'), touch(8.25, 'B1')]);
    const t0 = s.noteAt(0)!.time;           // 1.875; the next is at 2.125, on screen 200 ms in
    s.advance(t0 + 0.2, STEP);
    s.pressArea('B1' as Area, 2);           // exactly 125 ms from each
    expect(graded(seen)).toEqual(['B1:critical']);
    expect(seen[0]!.early).toBe(false);
    expect(seen[0]!.absDelta).toBe(0.125);
    s.advance(2.43, STEP);
    expect(graded(seen)).toEqual(['B1:critical', 'B1:miss']);   // the later one was left to be swept
  });
});

describe('a touch-hold', () => {
  test('keeps a head nobody pressed until 300 ms, as a touch keeps its note', () => {
    const { s, held, seen } = judge([hold(8, 'B1', 2)]);
    const t0 = s.noteAt(0)!.time;
    s.advance(t0 + 0.2, STEP);
    held.add('B1' as Area);
    s.pressArea('B1' as Area, t0 + 0.21);
    through(s, t0 + 0.21, t0 + 1.2);
    expect(graded(seen)).toEqual(['B1:great']);      // head great at +210 ms, body held to the tail
  });

  test('takes a head on the last frame inside the window, and loses it on the first outside', () => {
    const { s, held, seen } = judge([hold(8, 'B1', 2)]);
    const t0 = s.noteAt(0)!.time;
    s.advance(t0 + 0.3, STEP);                       // still inside: nothing is swept at exactly 300 ms
    held.add('B1' as Area);
    s.pressArea('B1' as Area, t0 + 0.3);
    through(s, t0 + 0.3, t0 + 1.3);
    expect(graded(seen)).toEqual(['B1:good']);       // head good at +300 ms, body held to the tail

    const late = judge([hold(8, 'B1', 2)]);
    late.s.advance(t0 + 19 * STEP, STEP);            // the first frame past it: the head is gone
    late.held.add('B1' as Area);
    late.s.pressArea('B1' as Area, t0 + 19 * STEP);
    through(late.s, t0 + 19 * STEP, t0 + 1.3);
    expect(graded(late.seen)).toEqual(['B1:miss']);
  });

  test('measures a body from a late head, not from the top of the note', () => {
    const { s, held, seen } = judge([hold(8, 'B1', 2)]);
    const t0 = s.noteAt(0)!.time;
    held.add('B1' as Area);
    s.pressArea('B1' as Area, t0 + 0.1);
    through(s, t0 + 0.1, t0 + 1.2);
    // a hold's final grade carries no timing of its own: that is the head's
    expect(seen).toEqual([{ pad: 'B1', j: 'critical', early: false, absDelta: 0 }]);
  });

  test('still loses a body let go after a late head', () => {
    const { s, held, seen } = judge([hold(8, 'B1', 2)]);
    const t0 = s.noteAt(0)!.time;
    held.add('B1' as Area);
    s.pressArea('B1' as Area, t0 + 0.1);
    for (let k = 1; k <= 40; k++) s.advance(t0 + 0.1 + k * STEP, STEP);   // 0.67 s of a 0.9 s body
    held.clear();
    through(s, t0 + 0.1 + 40 * STEP, t0 + 1.2);
    expect(graded(seen)).toEqual(['B1:perfect']);
  });

  test('measures a body from a late head inside a group as well', () => {
    const { s, held, seen } = judge([hold(8, 'B1'), hold(8, 'B2')]);   // an each pair: one body group
    const t0 = s.noteAt(0)!.time;
    through(s, t0, t0 + 0.15);
    for (const area of ['B1', 'B2'] as Area[]) {
      s.pressArea(area, t0 + 0.15);             // 150 ms in: critical
      held.add(area);
    }
    through(s, t0 + 0.15, t0 + 0.5);
    expect(graded(seen)).toEqual(['B1:critical', 'B2:critical']);     // held from the head to the tail
  });
});

describe('each touch', () => {
  test('credits the rest of a group that crosses the half as late as 300 ms', () => {
    const { s, seen } = judge([touch(8, 'B1'), touch(8, 'B2'), touch(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0 - 0.02);
    s.advance(t0 + 0.2, STEP);
    expect(seen).toHaveLength(1);                    // one of three is short of the half
    s.pressArea('B2' as Area, t0 + 0.26);            // good: the second of three
    s.advance(t0 + 0.27, STEP);
    expect(graded(seen)).toEqual(['B1:critical', 'B2:good', 'C:good']);
    expect(seen[2]!.absDelta).toBeCloseTo(0.26, 9);  // the timing of the hit that crossed the half
    expect(s.timing.summary(['touch']).count).toBe(2);
  });

  test('counts a miss as nothing toward the half, if one is ever registered', () => {
    // No press can hand in a miss any more: one later than 300 ms reaches no note. The rule stays,
    // for anything that settles a touch from here on.
    const group = new TouchGroup(3);
    group.register('miss', false, 0.31);
    expect(group.percent).toBe(0);
    expect(group.inherited).toBeNull();
    group.register('good', false, 0.26);
    expect(group.inherited).toBeNull();              // one of three
    group.register('critical', true, 0.01);
    expect(group.percent).toBeCloseTo(2 / 3, 9);    // not three of three
    /* the second of three is the hit that crosses, had the miss counted the first would have been */
    expect(group.inherited).toEqual({ judgment: 'critical', early: true, absDelta: 0.01 });
  });
});

describe('a key press', () => {
  test('is graded on the arcade key windows', () => {
    expect(WIN).toEqual({ critical: 0.0167, perfect: 0.05, great: 0.1, good: 0.15, miss: 0.15 });
    expect(SLIDE_WIN).toEqual({ critical: 0.1, perfect: 0.2, great: 0.3, good: 0.4, miss: 0.5 });
    const { s, seen } = judge([tap(8, 1), tap(9, 2)]);
    const t0 = s.noteAt(0)!.time;
    const t1 = s.noteAt(1)!.time;
    s.pressButton(1, t0 + 0.14);                     // inside the window: the last tier, a good
    expect(graded(seen)).toEqual(['good']);
    s.advance(t1, STEP);
    s.pressButton(2, t1 + 0.16);                     // outside it: nothing
    expect(graded(seen)).toEqual(['good']);
    s.pressButton(2, t1 + 0.09);
    expect(graded(seen)).toEqual(['good', 'great']);
  });
});

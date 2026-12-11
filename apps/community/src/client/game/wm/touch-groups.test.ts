// Adapted from AdingApkgg/wm c2ed50ac64ffde31179e2980847643044d5b4148 (MIT).
import { describe, expect, test } from 'bun:test';
import type { Chart as MceChart, Note as MceNote } from '../../../../../../packages/maimai-chart-engine/src/types';
import { type Area, padOf } from './areas';
import { buildPlayables, chartTiming, type Kind, type Playable } from './play';
import { JudgeSession } from './session';
import { touchGroups, type TouchGroup } from './touch-groups';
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
const counts = (o: Record<string, number>) => ({ critical: 0, perfect: 0, great: 0, good: 0, miss: 0, ...o });
const graded = (seen: { pad: Area | null; j: string }[]) => seen.map((x) => `${x.pad}:${x.j}`);

/** `held` is what the player is holding right now; `seen` every settled note, in order. */
const judge = (notes: Partial<MceNote>[]) => {
  const c = chart(notes);
  const playables = buildPlayables(c, chartTiming(c));
  const held = new Set<Area>();
  const seen: { pad: Area | null; j: string; early: boolean; absDelta: number }[] = [];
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

/** Steps the session through a hold body the way frames do, one frame past its tail. */
function through(s: JudgeSession, from: number, to: number) {
  const frames = Math.round((to - from) / STEP) + 1;
  for (let k = 1; k <= frames; k++) s.advance(from + k * STEP, STEP);
}
/** What a note was judged as; its timing is compared apart, for floats do not subtract exactly. */
const judged = (x: { pad: Area | null; j: string; early: boolean }) => ({ pad: x.pad, j: x.j, early: x.early });

describe('a touch press on one pad', () => {
  test('settles the earliest unjudged touch on that pad, inside the touch window', () => {
    const { s, seen, sounds } = judge([touch(8, 'B1'), touch(8.06, 'B1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0);
    expect(seen).toEqual([{ pad: 'B1', j: 'critical', early: false, absDelta: 0 }]);
    s.advance(t0 + 0.02, STEP);                     // the next one comes on screen
    s.pressArea('B1' as Area, t0 + 0.19);           // 190 ms into the second one: a perfect
    expect(graded(seen)).toEqual(['B1:critical', 'B1:perfect']);
    expect(s.counts).toEqual(counts({ critical: 1, perfect: 1 }));
    expect(sounds).toEqual(['touch', 'touch']);
  });

  test('finds nothing on another pad, nor outside the touch window', () => {
    const { s, seen, sounds } = judge([touch(8, 'B1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('A1' as Area, t0);
    s.pressArea('B1' as Area, t0 - 0.16);
    s.pressArea('B1' as Area, t0 + 0.31);
    expect(seen).toEqual([]);
    expect(sounds).toEqual([]);
    s.pressArea('B1' as Area, t0 + 0.26);
    expect(graded(seen)).toEqual(['B1:good']);
    expect(s.timing.summary(['touch']).count).toBe(1);
  });
});

describe('each touch', () => {
  test('once more than half of a group is hit, the rest are credited when their time comes', () => {
    const { s, seen, sounds } = judge([touch(8, 'B1'), touch(8, 'B2'), touch(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0 - 0.02);
    s.pressArea('B2' as Area, t0 - 0.02);
    expect(graded(seen)).toEqual(['B1:critical', 'B2:critical']);
    s.advance(t0 - 0.01, STEP);
    expect(seen).toHaveLength(2);                    // not before its own time
    s.advance(t0, STEP);
    expect(judged(seen[2]!)).toEqual({ pad: 'C', j: 'critical', early: true });
    expect(seen[2]!.absDelta).toBeCloseTo(0.02, 9);  // the timing of the hit that crossed the half
    expect(s.counts).toEqual(counts({ critical: 3 }));
    expect(s.bestCombo).toBe(3);
    expect(s.timing.summary(['touch']).count).toBe(2);   // a credited note is no input sample
    expect(sounds).toEqual(['touch', 'touch', 'touch']);
  });

  test('exactly half is not enough', () => {
    const { s, seen } = judge([touch(8, 'B1'), touch(8, 'B2')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0);
    s.advance(t0 + 0.31, STEP);
    expect(graded(seen)).toEqual(['B1:critical', 'B2:miss']);
    expect(s.counts).toEqual(counts({ critical: 1, miss: 1 }));
  });

  test('takes the grade of the hit that crossed the half, not the first or the last', () => {
    const { s, seen } = judge([touch(8, 'B1'), touch(8, 'B2'), touch(8, 'B3'), touch(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0);
    s.pressArea('B2' as Area, t0);
    s.pressArea('B3' as Area, t0 + 0.26);           // the third of four is the one that crosses
    s.pressArea('C1' as Area, t0 + 0.19);           // a real press still wins over the credit
    expect(graded(seen)).toEqual(['B1:critical', 'B2:critical', 'B3:good', 'C:perfect']);
  });

  test('is credited with the crossing grade when nobody presses it', () => {
    const { s, seen } = judge([touch(8, 'B1'), touch(8, 'B2'), touch(8, 'B3'), touch(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0);
    s.pressArea('B2' as Area, t0);
    s.pressArea('B3' as Area, t0 + 0.26);
    s.advance(t0 + 0.27, STEP);
    expect(judged(seen[3]!)).toEqual({ pad: 'C', j: 'good', early: false });
    expect(seen[3]!.absDelta).toBeCloseTo(0.26, 9);
    expect(s.counts).toEqual(counts({ critical: 2, good: 2 }));
  });

  test('keeps the crossing grade for the note still unpressed, whatever is hit after it', () => {
    const { s, seen } = judge([touch(8, 'A1'), touch(8, 'B1'), touch(8, 'B2'), touch(8, 'B3'), touch(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('A1' as Area, t0);                  // A1 reaches the rest through B1
    s.pressArea('B1' as Area, t0);
    s.pressArea('B2' as Area, t0 + 0.26);           // the third of five is the one that crosses
    s.pressArea('B3' as Area, t0 + 0.04);           // a later, better hit does not replace it
    s.advance(t0 + 0.27, STEP);
    expect(judged(seen[4]!)).toEqual({ pad: 'C', j: 'good', early: false });
    expect(seen[4]!.absDelta).toBeCloseTo(0.26, 9);
    expect(s.counts).toEqual(counts({ critical: 3, good: 2 }));
  });

  test('counts a note nobody reached in time as nothing toward the half', () => {
    const { s, seen, sounds } = judge([touch(8, 'B1'), touch(8, 'B2'), touch(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B2' as Area, t0);
    s.pressArea('B1' as Area, t0 + 0.31);           // too late for its note: no grade at all
    expect(graded(seen)).toEqual(['B2:critical']);
    expect(sounds).toEqual(['touch']);
    s.advance(t0 + 0.31, STEP);
    expect(graded(seen)).toEqual(['B2:critical', 'B1:miss', 'C:miss']);   // one of three is short
    expect(s.counts).toEqual(counts({ critical: 1, miss: 2 }));
    expect(s.timing.summary(['touch']).count).toBe(1);
  });

  test('credits nothing once the note is past its good window', () => {
    const { s, seen } = judge([touch(8, 'B1'), touch(8, 'B2'), touch(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0);
    s.pressArea('B2' as Area, t0 + 0.29);           // the half is crossed inside the window …
    s.advance(t0 + 0.31, STEP);                     // … but the frame that would credit lands after it
    expect(graded(seen)).toEqual(['B1:critical', 'B2:good', 'C:miss']);
  });

  test('reaches each notes only', () => {
    const apart = judge([touch(8, 'B1'), touch(9, 'B2')]);
    apart.s.pressArea('B1' as Area, apart.s.noteAt(0)!.time);
    apart.s.advance(apart.s.noteAt(1)!.time + 0.31, STEP);
    expect(graded(apart.seen)).toEqual(['B1:critical', 'B2:miss']);

    /* 50 ms later, on a sensor next to the group, but not an each: nothing carries over */
    const next = judge([touch(8, 'B1'), touch(8, 'B2'), touch(8.1, 'B3')]);
    const t0 = next.s.noteAt(0)!.time;
    next.s.pressArea('B1' as Area, t0);
    next.s.pressArea('B2' as Area, t0);
    next.s.advance(next.s.noteAt(2)!.time + 0.31, STEP);
    expect(graded(next.seen)).toEqual(['B1:critical', 'B2:critical', 'B3:miss']);
  });

  test('is credited afresh each time a figure recurs, and never from the times before', () => {
    const { s, seen } = judge([8, 12, 16, 20, 24, 28, 32, 36, 40, 44].flatMap((beat) => [
      touch(beat, 'B1'), touch(beat, 'B2'), touch(beat, 'C1'),
    ]));
    let t = 0;
    for (let k = 0; k < 10; k++) {
      const at = s.noteAt(3 * k)!.time;             // two seconds on screen by now
      through(s, t, at - 0.02);
      if (k < 8) { s.pressArea('B1' as Area, at); s.pressArea('B2' as Area, at); }   // two of three, on time
      t = at - 0.02;
    }
    through(s, t, s.noteAt(29)!.time + 0.3);
    const hit = ['B1:critical', 'B2:critical', 'C:critical'], lost = ['B1:miss', 'B2:miss', 'C:miss'];
    /* each figure is a group of its own: the third touch is credited eight times over, and the two
     * nobody played at the end get nothing from the sixteen hits before them */
    expect(graded(seen)).toEqual([...Array(8).fill(hit), ...Array(2).fill(lost)].flat());
    expect(s.counts).toEqual(counts({ critical: 24, miss: 6 }));
    expect(s.bestCombo).toBe(24);
    expect(s.timing.summary(['touch']).count).toBe(16);         // a credit is nobody's timing sample
  });
});

describe('each touch-hold', () => {
  test('that is exactly half of its group gets nothing', () => {
    const { s, held, seen } = judge([hold(8, 'B1'), hold(8, 'B2')]);
    const t0 = s.noteAt(0)!.time;
    held.add('B1' as Area);
    s.pressArea('B1' as Area, t0);
    through(s, t0, t0 + 0.5);
    expect(graded(seen)).toEqual(['B1:critical', 'B2:miss']);
  });

  test('takes its head from the group and its body from the fingers on the others', () => {
    const { s, held, seen } = judge([hold(8, 'B1'), hold(8, 'B2'), hold(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    held.add('B1' as Area);
    held.add('B2' as Area);
    s.pressArea('B1' as Area, t0);
    s.pressArea('B2' as Area, t0);
    s.advance(t0, STEP);                            // C1's head is credited here, unpressed
    through(s, t0, t0 + 0.5);
    expect(graded(seen)).toEqual(['B1:critical', 'B2:critical', 'C:critical']);
    expect(s.timing.summary(['touch-hold']).count).toBe(2);
  });

  test('with a credited head still has to be held when the others are not enough', () => {
    const { s, held, seen } = judge([hold(8, 'B1'), hold(8, 'B2'), hold(8, 'B3'), hold(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    held.add('B1' as Area);
    held.add('B2' as Area);
    s.pressArea('B1' as Area, t0);
    s.pressArea('B2' as Area, t0);
    s.pressArea('B3' as Area, t0);                   // three of four credit C1's head …
    through(s, t0, t0 + 0.5);
    /* … but two bodies of four are only half: nobody holds B3 or C1, so both lose their body */
    expect(graded(seen)).toEqual(['B1:critical', 'B2:critical', 'B3:good', 'C:good']);
  });

  test('is carried by the bodies of the others once more than half are held', () => {
    const triple = judge([hold(8, 'B1'), hold(8, 'B2'), hold(8, 'C1')]);
    const t0 = triple.s.noteAt(0)!.time;
    for (const area of ['B1', 'B2', 'C1'] as Area[]) {
      triple.s.pressArea(area, t0);                 // every head pressed, C1 let go at once
      if (area !== 'C1') triple.held.add(area);
    }
    through(triple.s, t0, t0 + 0.5);
    expect(graded(triple.seen)).toEqual(['B1:critical', 'B2:critical', 'C:critical']);

    const pair = judge([hold(8, 'B1'), hold(8, 'B2')]);
    pair.s.pressArea('B1' as Area, t0);
    pair.s.pressArea('B2' as Area, t0);
    pair.held.add('B1' as Area);
    through(pair.s, t0, t0 + 0.5);
    expect(graded(pair.seen)).toEqual(['B1:critical', 'B2:good']);   // one of two is only half
  });

  test('is not voted for by heads nobody has taken yet, however their sensors are held', () => {
    const { s, held, seen } = judge([hold(8, 'B1', 1.5), hold(8, 'B2', 1.5), hold(8, 'C1', 1.5)]);
    const t0 = s.noteAt(0)!.time;
    s.pressArea('B1' as Area, t0);                   // one head taken and let go at once
    held.add('B2' as Area);
    held.add('C' as Area);                           // two fingers rest on sensors whose heads were never taken
    through(s, t0, t0 + 0.75);
    /* an unjudged head does not vote: B1 is carried by nobody until the other two are missed at 300 ms
     * and count as missed heads — the last 25 of 45 frames, 0.56 of the body: two steps, not none */
    expect(graded(seen)).toEqual(['B1:great', 'B2:miss', 'C:miss']);
  });

  test('a head nobody pressed keeps counting against the others until the note is over', () => {
    const { s, held, seen } = judge([hold(8, 'A1'), hold(8, 'B1'), hold(8, 'B2'), hold(8, 'A2'), hold(8, 'B3'), hold(8, 'C1')]);
    const t0 = s.noteAt(0)!.time;
    for (const area of ['A1', 'A2', 'B1'] as Area[]) {
      s.pressArea(area, t0);                       // three of six is only half: nothing is credited
      if (area !== 'B1') held.add(area);
    }
    through(s, t0, t0 + 0.5);
    /* the three unpressed heads are missed at 300 ms but stay in the group: two held of six never
     * reach the half, and B1 — hit, then let go — loses its whole body */
    expect(graded(seen)).toEqual(['A1:critical', 'B1:good', 'B2:miss', 'A2:critical', 'B3:miss', 'C:miss']);
  });

  test('counts for the others once its sensor is held, head or no head, to the last frame of all', () => {
    /* first in the chart: the three that are held but never pressed for their heads */
    const { s, held, seen } = judge([
      hold(8, 'C1'), hold(8, 'E2'), hold(8, 'E3'), hold(8, 'B1'), hold(8, 'B2'), hold(8, 'B3'),
    ]);
    const t0 = s.noteAt(4)!.time;
    for (const area of ['B1', 'C', 'E2', 'E3'] as Area[]) held.add(area);
    for (const area of ['B1', 'B2', 'B3'] as Area[]) s.pressArea(area, t0);   // three of six: half, nothing credited
    through(s, t0, t0 + 0.5);
    /* the three unpressed heads are missed at 300 ms (frame 19) and stay: from the next frame four
     * of the six sensors are held, so B2 and B3 — hit, then let go — are carried for the last 11 of
     * 30 frames. The frame they all end is one of them, though the three whose votes carry them are
     * settled first: a hold ending now still counts in the vote */
    expect(graded(seen)).toEqual(['C:miss', 'E2:miss', 'E3:miss', 'B1:critical', 'B2:great', 'B3:great']);
  });

  test('a head nobody reached in time keeps counting against the others', () => {
    const { s, held, seen } = judge([
      hold(8, 'A1'), hold(8, 'B1'), hold(8, 'B2'), hold(8, 'A2'), hold(8, 'B3'), hold(8, 'B4'), hold(8, 'C1'),
    ]);
    const t0 = s.noteAt(0)!.time;
    for (const area of ['B1', 'B2', 'B3'] as Area[]) {
      s.pressArea(area, t0);                       // three of seven: short of the half
      held.add(area);
    }
    for (let k = 1; k <= 18; k++) s.advance(t0 + k * STEP, STEP);   // to 300 ms, the last frame inside
    s.pressArea('C1' as Area, t0 + 0.3);           // the fourth, on it: the half is crossed too late
    through(s, t0 + 0.3, t0 + 0.5);
    /* the three unpressed heads are missed at 300 ms, before any frame could credit them, and stay
     * in the group: three held of seven never reach the half, so C1 — hit, then let go — loses its
     * body */
    expect(graded(seen)).toEqual(['A1:miss', 'B1:critical', 'B2:critical', 'A2:miss', 'B3:critical', 'B4:miss', 'C:good']);
  });

  test('stops counting toward the others once it has ended', () => {
    const { s, held, seen } = judge([hold(8, 'B1'), hold(8, 'B2'), hold(8, 'C1', 3)]);
    const t0 = s.noteAt(0)!.time;
    for (const area of ['B1', 'B2', 'C1'] as Area[]) {
      s.pressArea(area, t0);
      if (area !== 'C1') held.add(area);
    }
    through(s, t0, t0 + 0.5);                       // B1 and B2 end holding two of three: C1 is carried
    held.clear();
    through(s, t0 + 0.5, t0 + 1.5);                 // alone now, C1 is not: two thirds of a body held
    expect(graded(seen)).toEqual(['B1:critical', 'B2:critical', 'C:great']);
  });
});

describe('a short each touch-hold', () => {
  test('carried throughout is whole to the tail, wherever the tail falls between frames', () => {
    const { s, held, seen } = judge([hold(8.3967, 'B1', 0.3), hold(8.3967, 'B2', 0.3), hold(8.3967, 'C1', 0.3)]);
    const t0 = s.noteAt(2)!.time;           // 2.1983: the tail at 2.3483 falls just short of a frame
    through(s, 0, t0 - 0.02);
    for (const pad of ['B1', 'B2']) { held.add(pad as Area); s.pressArea(pad as Area, t0); }
    through(s, 0, t0 + 0.3);
    expect(graded(seen)).toEqual(['B1:critical', 'B2:critical', 'C:critical']);
  });
});

describe('a keyboard hold', () => {
  test('that ends while another is in play reports in the order it always did', () => {
    const key = (beat: number, button: number, beats = 1): Partial<MceNote> => ({
      type: 'hold-start', timingMs: beat * 500, timing: beat, position: button, duration: beats, bpm: 120,
    } as Partial<MceNote>);
    const c = chart([key(8, 1), key(8, 2, 2)]);
    const log: string[] = [];
    const s = new JudgeSession(buildPlayables(c, chartTiming(c)), {
      layout: () => LAYOUT,
      input: { isHeld: (button) => button === 1 || button === 2, isAreaHeld: () => false },
      hooks: {
        onHeldChange: (n, on) => { log.push(`held ${n.button}:${on ? 1 : 0}`); },
        onConsume: (n) => { log.push(`consumed ${n.button}`); },
        onCombo: (combo) => { log.push(`combo ${combo}`); },
        onJudgment: (n, j) => { log.push(`judged ${n.button} ${j}`); },
      },
    }, 2);
    s.advance(0, STEP);
    s.pressButton(1, 2);
    s.pressButton(2, 2);
    s.advance(2 + 0.5 - STEP, STEP);
    log.length = 0;
    s.advance(2 + 0.5, STEP);        // hold 1 ends this frame; hold 2 is still in its body
    // down on both frames there were, across the whole body: whole, so the head's own grade
    expect(log).toEqual(['held 1:1', 'held 1:0', 'consumed 1', 'combo 1', 'judged 1 critical', 'held 2:1']);
  });
});

describe('which touches share a group', () => {
  const note = (kind: Kind, area: Area | undefined, time: number, src: object = {}): Playable =>
    ({ kind, area, time, src, button: 0, isBreak: false, isEx: false, isEach: false }) as unknown as Playable;
  /** A label per note: same number, same head group; null for a note in no group. */
  const labels = (notes: Playable[]): (number | null)[] => {
    const ids = new Map<TouchGroup, number>();
    const { headOf } = touchGroups(notes);
    return notes.map((n) => {
      const g = headOf.get(n);
      if (!g) return null;
      if (!ids.has(g)) ids.set(g, ids.size + 1);
      return ids.get(g)!;
    });
  };

  test('each touches on neighbouring sensors form one group, and the centre disc joins every B', () => {
    const notes = [note('touch', 'B1', 1), note('touch', 'B2', 1), note('touch', 'C1', 1)];
    expect(labels(notes)).toEqual([1, 1, 1]);
    expect(touchGroups(notes).headOf.get(notes[0]!)!.members).toBe(3);
  });

  test('sensors that are not neighbours stay apart, and a chain joins through the middle', () => {
    expect(labels([note('touch', 'B1', 1), note('touch', 'B5', 1)])).toEqual([1, 2]);
    expect(labels([note('touch', 'B1', 1), note('touch', 'B2', 1), note('touch', 'B3', 1)])).toEqual([1, 1, 1]);
  });

  test('C1 and C2 are the same sensor', () => {
    expect(labels([note('touch', 'C1', 1), note('touch', 'B4', 1)])).toEqual([1, 1]);
    expect(labels([note('touch', 'C2', 1), note('touch', 'B4', 1)])).toEqual([1, 1]);
  });

  test('a touch that is not an each is in no group, even next to one', () => {
    expect(labels([note('touch', 'B1', 1), note('touch', 'B2', 1), note('touch', 'B3', 1.05)])).toEqual([1, 1, null]);
    expect(labels([note('touch', 'B1', 1)])).toEqual([null]);
  });

  test('a slide at the same instant does not make it an each; a star with its track counts once', () => {
    expect(labels([note('touch', 'B1', 1), note('slide', undefined, 1, { s: 2 })])).toEqual([null, null]);
    const star = note('touch', 'B1', 1), head = note('slide-head', undefined, 1, { s: 2 }), track = note('slide', undefined, 1, { s: 2 });
    expect(labels([star, head, track])).toEqual([1, null, null]);
    expect(touchGroups([star, head, track]).headOf.get(star)!.members).toBe(1);
  });

  test('gives touch-holds a body group of their own', () => {
    const tap = note('touch', 'B1', 1), keep = note('touch-hold', 'B2', 1);
    const g = touchGroups([tap, keep]);
    expect(g.headOf.get(tap)).toBe(g.headOf.get(keep));
    expect(g.bodyOf.has(tap)).toBe(false);
    expect(g.bodyOf.get(keep)!.members).toBe(1);
  });

  test('an instant is anchored on its first note and closed 2 ms after it', () => {
    expect(labels([note('touch', 'B1', 1), note('touch', 'B2', 1.001)])).toEqual([1, 1]);
    expect(labels([note('touch', 'B1', 1), note('touch', 'B2', 1.003)])).toEqual([null, null]);
    /* the third is 2 ms from the second, but 3 ms from the first, which the instant is counted from */
    expect(labels([note('touch', 'B1', 1), note('touch', 'B2', 1.001), note('touch', 'B3', 1.003)])).toEqual([1, 1, null]);
  });

  test('is found whatever order the notes come in', () => {
    expect(labels([note('touch', 'B3', 1.003), note('touch', 'B1', 1), note('touch', 'B2', 1.001)])).toEqual([null, 1, 1]);
  });

  test('the same figure later in the chart is a group of its own', () => {
    const notes = [8, 10, 12].flatMap((beat) => [
      note('touch', 'B1', beat), note('touch', 'B2', beat), note('touch', 'C1', beat),
    ]);
    expect(labels(notes)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
  });
});

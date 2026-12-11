// Adapted from AdingApkgg/wm c2ed50ac64ffde31179e2980847643044d5b4148 (MIT).
import { describe, expect, test } from 'bun:test';
import type { Chart as MceChart, Note as MceNote } from '../../../../../../packages/maimai-chart-engine/src/types';
import { buildPlayables, chartTiming } from './play';
import { JudgeSession } from './session';
import type { Layout } from './slide';

/* A key hold's body is measured from its head, wherever the head was judged — as a touch-hold's is. */

const LAYOUT: Layout = { cx: 500, cy: 500, radius: 400 };
const STEP = 1 / 60;
const chart = (notes: Partial<MceNote>[]) =>
  ({ bpm: 120, firstMs: 0, notes, timingEvents: [] }) as unknown as MceChart;
const hold = (beat: number, button: number, beats = 1): Partial<MceNote> => ({
  type: 'hold-start', position: button, timingMs: beat * 500, timing: beat, duration: beats, bpm: 120,
} as Partial<MceNote>);

type Seen = { button: number | null; kind: string; j: string };

/**
 * Keys are down on the frame clock, as the real input state is: `down(b, at)` holds key `b` on every
 * frame from `at` on, `up(b, at)` releases it from `at` on.
 */
const judge = (notes: Partial<MceNote>[]) => {
  const c = chart(notes);
  const playables = buildPlayables(c, chartTiming(c));
  const keys = new Map<number, [number, number]>();
  let now = 0;
  const seen: Seen[] = [];
  const s = new JudgeSession(
    playables,
    {
      layout: () => LAYOUT,
      input: {
        isHeld: (b) => { const k = keys.get(b); return !!k && now >= k[0] && now < k[1]; },
        isAreaHeld: () => false,
      },
      hooks: { onJudgment: (n, j) => { seen.push({ button: n.button ?? null, kind: n.kind, j }); } },
    },
    2,
  );
  const frame = (t: number) => { now = t; s.advance(t, STEP); };
  frame(0);
  /** Runs the frames from the clock's position up to and including `to`. */
  const through = (to: number) => {
    for (let k = Math.round(now / STEP) + 1; k <= Math.round(to / STEP); k++) frame(k * STEP);
  };
  return {
    s, seen, through, frame,
    graded: () => seen.map((x) => `${x.button}:${x.j}`),
    down: (b: number, at: number) => { keys.set(b, [at, Infinity]); },
    up: (b: number, at: number) => { keys.set(b, [-Infinity, at]); },
  };
};

describe('a key hold', () => {
  // Key windows are the arcade's: 60 ms is a great head, 110 ms a good one, and a press more than
  // 150 ms late takes nothing, so the note misses on its clock.
  test('is measured from a head that came late, so holding from it to the tail keeps the head grade', () => {
    const { s, down, through, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;           // 2.0
    down(1, t0 + 0.04);
    s.pressButton(1, t0 + 0.06);            // 60 ms late: a great head
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:great']);
  });

  test.each([[0.06, 'great'], [0.11, 'good']])('drops no further for a head %ss late, held to the tail', (late, head) => {
    const { s, down, through, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0 + late);
    s.pressButton(1, t0 + late);
    through(t0 + 0.5);
    expect(graded()).toEqual([`1:${head}`]);   // against the whole body each came out one step lower
  });

  test('is still a miss when the head was too late for its window, however long it is held', () => {
    const { s, down, through, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0 + 0.16);
    s.pressButton(1, t0 + 0.16);           // 160 ms late: past the window, so the press takes nothing
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:miss']);
  });

  test('is measured from the note itself when the head was early, so an early press lengthens nothing', () => {
    const { s, down, through, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0 - 0.05);
    s.pressButton(1, t0 - 0.05);           // a great head; from here to the tail is longer than the body
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:great']);
  });

  test('is measured from the note itself when the head was early and the key leaves partway', () => {
    const { s, down, up, through, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0 - 0.03);
    s.pressButton(1, t0 - 0.03);           // a perfect head, down from 1.97
    through(t0 + 0.3333);                 // … to 2.3333: two thirds of the body, less a hair
    up(1, t0 + 0.34);
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:good']);  // the 30 ms before the note are not part of the body: a great if they were
  });

  test('still drops when the key leaves before the tail', () => {
    const { s, down, up, through, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0 + 0.06);
    s.pressButton(1, t0 + 0.06);            // a great head
    through(t0 + 0.35);
    up(1, t0 + 0.36);                       // 140 ms before the tail: about a third of what is left
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:good']);
  });

  test('is missed as before when nobody takes the head', () => {
    const { s, through, graded } = judge([hold(8, 1)]);
    through(s.noteAt(0)!.time + 0.5);
    expect(graded()).toEqual(['1:miss']);
  });

  test('measures each key on its own', () => {
    const { s, down, up, through, graded } = judge([hold(8, 1), hold(8, 2)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0 + 0.06);
    s.pressButton(1, t0 + 0.06);            // late head, held to the tail
    down(2, t0);
    s.pressButton(2, t0);                   // on time, let go 140 ms before the tail
    through(t0 + 0.35);
    up(2, t0 + 0.36);
    through(t0 + 0.5);
    expect(graded().slice().sort()).toEqual(['1:great', '2:perfect']);
  });
});

describe('the share of a body that was held', () => {
  // A third of a beat at 120 BPM, on a timing point that is not on a frame boundary: its tail falls
  // just after a frame, and a head taken a little late lands just after one too.
  const short = (beat: number, beats: number) => hold(beat, 1, beats);

  test('is counted from the head to the tail themselves, not as whole frames, so a short one held throughout is whole', () => {
    const { s, down, through, graded } = judge([short(8.02, 0.3)]);
    const t0 = s.noteAt(0)!.time;           // 2.01; the tail is at 2.16
    through(t0 + 0.04);                     // it comes on screen 10 ms in
    down(1, t0 + 0.061);
    s.pressButton(1, t0 + 0.061);           // a great head, just past the frame at 2.0667
    through(t0 + 0.2);
    expect(graded()).toEqual(['1:great']);  // whole frames made it 0.083 of 0.09: one step down
  });

  test('stops where the key is first seen up, at the frame, not a whole frame before', () => {
    const { s, down, up, through, graded } = judge([short(8.02, 0.3)]);
    const t0 = s.noteAt(0)!.time;
    through(t0);
    down(1, t0 + 0.01);
    s.pressButton(1, t0 + 0.01);            // a critical head at 2.02
    through(t0 + 0.1);                      // down on the frames up to 2.1167
    up(1, t0 + 0.111);                     // first seen up on the frame at 2.1333
    through(t0 + 0.2);
    expect(graded()).toEqual(['1:perfect']); // 0.0967 of the 0.14 body: 0.69, one step. A whole frame
                                              // earlier it would be 0.57, and a great
  });

  test('does not give back the stretch the key was let go for when it comes down again', () => {
    const { s, down, up, through, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0);
    s.pressButton(1, t0);                   // a critical head
    through(t0 + 0.19);
    up(1, t0 + 0.2);                        // let go from 2.2 …
    through(t0 + 0.2833);
    down(1, t0 + 0.3);                      // … and down again from 2.3 to the tail
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:perfect']); // 0.4 of 0.5: one step, not none
  });

  test('is counted from the head and not the top of the note when the key is let go', () => {
    const { s, down, up, through, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0 + 0.03);
    s.pressButton(1, t0 + 0.03);            // a perfect head 30 ms in
    through(t0 + 0.33);
    up(1, t0 + 0.34);                       // let go with 0.303 of the 0.47 held: under two thirds
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:good']);   // counted from the top of the note it would be a great
  });

  test('counts the re-run after a rewind again on top, as whole frames did, instead of taking held time away', () => {
    const { s, down, up, through, frame, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0);
    s.pressButton(1, t0);                   // a critical head
    through(t0 + 0.1833);
    up(1, t0 + 0.1834);                     // let go at 2.1834 …
    through(t0 + 0.2833);                   // … and the player pauses on the frame at 2.2833
    down(1, t0 - 0.7);                      // back in with the key down from 1.3, where the rewind starts
    for (let k = Math.round((t0 - 0.7) / STEP); k <= Math.round((t0 + 0.1) / STEP); k++) frame(k * STEP);
    up(1, t0 + 0.1);                        // let go again 100 ms into the second pass
    for (let k = Math.round((t0 + 0.1) / STEP) + 1; k <= Math.round((t0 + 0.5) / STEP); k++) frame(k * STEP);
    // 0.1833 before the pause and 0.1 from the head on the second pass: 0.57 of the body, a great.
    // Taken away, the first frame back would cost the whole second pass: a good
    expect(graded()).toEqual(['1:great']);
  });

  test('counts the re-run after a rewind from the head again, so a short one held on the second pass is whole', () => {
    const { s, down, up, through, frame, graded } = judge([short(8.02, 0.58)]);   // 2.01 to 2.3, its tail on a frame
    const t0 = s.noteAt(0)!.time;
    through(t0);
    down(1, t0 + 0.0234);
    s.pressButton(1, t0 + 0.0234);         // a perfect head at 2.0334, just past a frame …
    up(1, t0 + 0.0234);                    // … let go at once
    through(t0 + 0.0733);                  // the player pauses on the frame at 2.0833
    down(1, t0 - 0.9267);                  // back in with the key down from 1.0833, where the rewind starts
    for (let k = Math.round((t0 - 0.9267) / STEP); k <= Math.round((t0 + 0.29) / STEP); k++) frame(k * STEP);
    // held to the tail on the second pass, with nothing before the pause: whole, the head's grade
    expect(graded()).toEqual(['1:perfect']);  // counted from the frame the clock was back on it would be a great
  });

  test('is not re-credited from the head by a small dip of the clock', () => {
    const { s, down, up, through, frame, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0);
    s.pressButton(1, t0);                   // a critical head
    through(t0 + 0.1);                      // held to 2.1 …
    frame(t0 + 0.095);                      // … the clock dips 5 ms with the key still down
    up(1, t0 + 0.1);                        // … and it is let go
    through(t0 + 0.5);
    expect(graded()).toEqual(['1:good']);   // 0.1 of 0.5: three steps. Counted again from the head it would be a great
  });

  test('is a dip too, up to a quarter of a second back, and not the rewind after a pause', () => {
    const { s, down, up, through, frame, graded } = judge([hold(8, 1)]);
    const t0 = s.noteAt(0)!.time;
    down(1, t0);
    s.pressButton(1, t0);                   // a critical head
    through(t0 + 0.25);                     // held to 2.25 …
    frame(t0 + 0.05);                       // … the clock steps back 0.2 s with the key still down …
    frame(t0 + 0.2667);                     // … and goes on past where it was, the key down to 2.2667
    up(1, t0 + 0.2667);                     // … and it is let go
    for (let k = Math.round((t0 + 0.2667) / STEP) + 1; k <= Math.round((t0 + 0.5) / STEP); k++) frame(k * STEP);
    // 0.25 before and 0.2167 after: 0.93 of the body, a perfect. Taken for the app's rewind, the step back
    // would count from the head as well: past the whole body, a critical
    expect(graded()).toEqual(['1:perfect']);
  });

  test('is whole for a long one held throughout, on any timing point', () => {
    const { s, down, through, graded } = judge([short(8.37, 1)]);
    const t0 = s.noteAt(0)!.time;
    through(t0 + 0.02);
    down(1, t0 + 0.03);
    s.pressButton(1, t0 + 0.03);
    through(t0 + 0.6);
    expect(graded()).toEqual(['1:perfect']);
  });
});

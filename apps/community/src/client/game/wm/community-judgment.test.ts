import { expect, test } from 'bun:test';
import { parseSimaiChart } from '../../../../../../packages/maimai-chart-engine/src/core/parser/SimaiParser';
import { buildPlayables, chartTiming } from './play';
import { JudgeSession } from './session';

const layout = { cx: 180, cy: 200, radius: 150 };

function session(body: string, playbackRate: number, useEx = false) {
  const chart = parseSimaiChart(`&inote_4=(120){4}${body},E`, 4);
  const notes = buildPlayables(chart, chartTiming(chart));
  const judge = new JudgeSession(notes, {
    layout: () => layout,
    input: { isHeld: () => true, isAreaHeld: () => true },
    playbackRate,
    useEx,
  }, 2);
  judge.lateSec = 0.07;
  const raw = (songTime: number) => songTime + judge.lateSec;
  judge.advance(raw(0), 0);
  return { judge, notes, raw };
}

test.each([0.5, 2])('key timing and samples stay in real elapsed seconds at rate %s', rate => {
  const { judge, raw } = session('1', rate);
  judge.pressButton(1, raw(0.08 * rate));
  expect(judge.counts.great).toBe(1);
  expect(judge.timing.summary(['tap']).avgMs).toBeCloseTo(80);
});

test.each([0.5, 2])('touch early bound and timeout scale at rate %s', rate => {
  const early = session('B1', rate);
  early.judge.pressArea('B1', early.raw(-0.16 * rate));
  expect(early.judge.dxScore).toBe(0);
  early.judge.pressArea('B1', early.raw(-0.14 * rate));
  expect(early.judge.counts.critical).toBe(1);
  expect(early.judge.timing.summary(['touch']).avgMs).toBeCloseTo(-140);

  const late = session('B1', rate);
  late.judge.advance(late.raw(0.29 * rate), 999);
  expect(late.judge.counts.miss).toBe(0);
  late.judge.pressArea('B1', late.raw(0.29 * rate));
  expect(late.judge.counts.good).toBe(1);
  expect(late.judge.timing.summary(['touch']).avgMs).toBeCloseTo(290);

  const expired = session('B1', rate);
  expired.judge.advance(expired.raw(0.301 * rate), 0);
  expect(expired.judge.counts.miss).toBe(1);
});

test.each([0.5, 2])('each credit keeps real-time crossing timing at rate %s', rate => {
  const { judge, raw } = session('B1/B2/B3', rate);
  judge.pressArea('B1', raw(0.19 * rate));
  judge.pressArea('B2', raw(0.24 * rate));
  judge.advance(raw(0.29 * rate), 0);
  expect(judge.counts.perfect).toBe(1);
  expect(judge.counts.great).toBe(2);
  expect(judge.timing.summary(['touch']).count).toBe(2);
  expect(judge.timing.summary(['touch']).avgMs).toBeCloseTo(215);
});

test.each([0.5, 2])('late key and touch-hold bodies integrate song time with arbitrary dt at rate %s', rate => {
  const key = session('1h[4:1]', rate);
  key.judge.pressButton(1, key.raw(0.04 * rate));
  key.judge.advance(key.raw(0.5), 0);
  expect(key.judge.counts.perfect).toBe(1);
  expect(key.judge.timing.summary(['hold']).avgMs).toBeCloseTo(40);

  const touch = session('Ch[4:1]', rate);
  touch.judge.pressArea('C', touch.raw(0.19 * rate));
  touch.judge.advance(touch.raw(0.5), 999);
  expect(touch.judge.counts.perfect).toBe(1);
  expect(touch.judge.timing.summary(['touch-hold']).avgMs).toBeCloseTo(190);
});

test.each([0.5, 2])('slide completion grade and sample normalize by rate %s', rate => {
  const { judge, notes, raw } = session('1?-5[4:1]', rate);
  const track = notes.findIndex(n => n.kind === 'slide');
  const note = notes[track];
  const end = note.time + note.slideDelay! + note.slideDur!;
  for (const area of judge.traceAreas(track)) judge.pressArea(area, raw(end + 0.25 * rate));
  expect(judge.counts.great).toBe(1);
  expect(judge.timing.summary(['slide']).avgMs).toBeCloseTo(250);
});

test('practice EX applies to an EX-marked touch playable and preserves its timing sample', () => {
  const { judge, notes, raw } = session('B1', 1, true);
  // Touch parsing has no EX modifier. Exercise the existing judge-level Playable contract directly.
  notes[0].isEx = true;
  judge.pressArea('B1', raw(0.24));
  expect(judge.counts.critical).toBe(1);
  expect(judge.timing.summary(['touch']).avgMs).toBeCloseTo(240);
});

test('mixed tap, BREAK and hold retain achievement weights, break bonus and DX contributions', () => {
  const { judge, raw } = session('1,2b,3h[4:1]', 1);
  judge.pressButton(1, raw(0.08));
  judge.pressButton(2, raw(0.54));
  judge.pressButton(3, raw(1));
  judge.advance(raw(1.5), 0);
  expect(judge.counts).toEqual({ critical: 1, perfect: 1, great: 1, good: 0, miss: 0 });
  expect(judge.achievement()).toBeCloseTo(98);
  expect(judge.dxScore).toBe(6);
  expect(judge.dxMax).toBe(9);
  expect(judge.bestCombo).toBe(3);
  expect(judge.clearType()).toBe('FC+');
  judge.finishSegment();
  expect(judge.noteCount).toBe(3);
  expect(judge.settled).toBe(true);
});

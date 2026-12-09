import { expect, test } from "bun:test";
import { parseSimaiChart } from "../../../../../../packages/maimai-chart-engine/src/core/parser/SimaiParser";
import { buildPlayables, chartTiming } from "./play";
import { JudgeSession } from "./session";
import { barChain, buttonPos, pointAlongPath } from "./slide";

const layout = { cx: 180, cy: 200, radius: 150 };
const parse = (body: string) => parseSimaiChart(`&first=0.25\n&inote_4=(120){4}${body},E`, 4);

test("the shared Simai parser drives tap, hold, touch, touch-hold and traced slide judgments", () => {
  const chart = parse("1,2h[4:1],C,Ch[4:1],3-7[4:1]");
  const timing = chartTiming(chart);
  const notes = buildPlayables(chart, timing);
  expect(notes.map(({ kind, time }) => [kind, time])).toEqual([
    ["tap", 0.25], ["hold", 0.75], ["touch", 1.25], ["touch-hold", 1.75],
    ["slide-head", 2.25], ["slide", 2.25],
  ]);
  for (const note of notes) {
    expect(chart.notes.some((source) => source === note.src)).toBe(true);
    expect(timing.toMs(note.time)).toBe(note.src.timingMs);
  }
  expect(notes[1].duration).toBe(0.5);
  expect(notes[3].duration).toBe(0.5);
  expect(notes[4].src).toBe(notes[5].src);

  let buttonHeld = false;
  let centerHeld = false;
  const consumed: [string, boolean][] = [];
  const judge = new JudgeSession(notes, {
    layout: () => layout,
    input: {
      isHeld: (button) => buttonHeld && button === 2,
      isAreaHeld: (area) => centerHeld && area === "C",
    },
    hooks: { onConsume: (note, headOnly) => consumed.push([note.kind, headOnly]) },
  }, 0.5);
  judge.advance(0.25, 0);
  judge.pressButton(1, 0.25);
  judge.advance(0.75, 0);
  judge.pressButton(2, 0.75);
  buttonHeld = true;
  for (let frame = 1; frame <= 30; frame++) judge.advance(0.75 + frame / 60, 1 / 60);
  buttonHeld = false;
  judge.pressArea("C", 1.25);
  judge.advance(1.75, 0);
  judge.pressArea("C", 1.75);
  centerHeld = true;
  for (let frame = 1; frame <= 30; frame++) judge.advance(1.75 + frame / 60, 1 / 60);
  centerHeld = false;
  judge.pressButton(3, 2.25);

  const trace = judge.traceAreas(5);
  expect(trace[0]).toBe("A3");
  expect(trace).toContain("C");
  expect(trace.at(-1)).toBe("A7");
  const slide = notes[5];
  trace.forEach((area, i) => {
    judge.pressArea(area, slide.time + slide.slideDelay! + slide.slideDur! * i / (trace.length - 1));
  });
  judge.advance(5, 0);

  expect(consumed).toEqual([
    ["tap", false], ["hold", false], ["touch", false], ["touch-hold", false],
    ["slide-head", true], ["slide", false],
  ]);
  expect(judge.counts).toEqual({ critical: 6, perfect: 0, great: 0, good: 0, miss: 0 });
  expect(judge.dxScore).toBe(judge.dxMax);
  expect(judge.achievement()).toBeCloseTo(100);
  expect(judge.settled).toBe(true);
  expect(judge.clearType()).toBe("AP+");
});

test("unplayed notes miss once, including a headless slide and a hold", () => {
  const chart = parse("1,2h[4:1],3?-7[4:1]");
  const notes = buildPlayables(chart, chartTiming(chart));
  expect(notes.map((n) => n.kind)).toEqual(["tap", "hold", "slide"]);
  const judge = new JudgeSession(notes, {
    layout: () => layout,
    input: { isHeld: () => false, isAreaHeld: () => false },
  }, 0.5);
  judge.advance(10, 0);
  judge.advance(11, 0);
  expect(judge.counts.miss).toBe(3);
  expect(judge.settled).toBe(true);
  expect(judge.clearType()).toBe("FAILED");
});

test("a parsed split slide has one head and judges each track with its own timing and flags", () => {
  const chart = parse("1b-5[0.25##0.5]*-3b[0.5##1]");
  const notes = buildPlayables(chart, chartTiming(chart));
  expect(notes).toMatchObject([
    { kind: "slide-head", isBreak: true, isEach: false },
    { kind: "slide", slidePathIndex: 0, slideDelay: 0.25, slideDur: 0.5, isBreak: false, isEach: false },
    { kind: "slide", slidePathIndex: 1, slideDelay: 0.5, slideDur: 1, isBreak: true, isEach: false },
  ]);
  expect(notes.every((note) => note.src === chart.notes[0])).toBe(true);

  const consumed: [string, number | undefined, boolean][] = [];
  const judge = new JudgeSession(notes, {
    layout: () => layout,
    input: { isHeld: () => false, isAreaHeld: () => false },
    hooks: { onConsume: (note, headOnly) => consumed.push([note.kind, note.slidePathIndex, headOnly]) },
  }, 0.5);
  judge.advance(0.25, 0);
  judge.pressButton(1, 0.25);
  const traceTrack = (index: number) => {
    const track = notes[index];
    const trace = judge.traceAreas(index);
    trace.forEach((area, i) => {
      judge.pressArea(area, track.time + track.slideDelay! + track.slideDur! * i / (trace.length - 1));
    });
  };
  expect(judge.traceAreas(1).at(-1)).toBe("A5");
  expect(judge.traceAreas(2).at(-1)).toBe("A3");
  traceTrack(1);
  expect(consumed).toEqual([["slide-head", undefined, true], ["slide", 0, false]]);
  expect(judge.settled).toBe(false);
  traceTrack(2);
  judge.advance(2, 0);
  expect(consumed.at(-1)).toEqual(["slide", 1, false]);
  expect(judge.counts.critical).toBe(3);
  expect(judge.achievement()).toBeCloseTo(101);
  expect(judge.settled).toBe(true);
});

test("geometry does not reuse or mutate renderer caches on shared note segments", () => {
  const chart = parse("1-5[4:1]");
  const segs = buildPlayables(chart, chartTiming(chart))[1].slideSegs!;
  const seg = segs[0];
  const rendererChain = [{ x: -1, y: -2, angle: 0 }];
  const rendererLut = [{ x: -3, y: -4, angle: 0, s: 0 }];
  seg.cachedChain = rendererChain;
  seg.cachedChainRadius = layout.radius;
  seg.cachedLut = rendererLut;
  seg.cachedRadius = layout.radius;
  expect(pointAlongPath(0, segs, layout)).toMatchObject(buttonPos(1, layout));
  const bars = barChain(seg, layout)!;
  const shifted = { ...layout, cx: layout.cx + 40, cy: layout.cy - 20 };
  const shiftedBars = barChain(seg, shifted)!;
  expect(shiftedBars[0].x - bars[0].x).toBeCloseTo(40);
  expect(shiftedBars[0].y - bars[0].y).toBeCloseTo(-20);
  expect(pointAlongPath(0, segs, shifted)).toMatchObject(buttonPos(1, shifted));
  expect(seg.cachedChain).toBe(rendererChain);
  expect(seg.cachedLut).toBe(rendererLut);
});

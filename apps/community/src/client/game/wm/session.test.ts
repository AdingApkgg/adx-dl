import { expect, test } from "bun:test";
import { parseSimaiChart } from "@lxns-network/maimai-chart-engine/parser";
import { buildPlayables, chartTiming } from "./play";
import { JudgeSession } from "./session";

function session(body: string, useEx = false) {
  const chart = parseSimaiChart(`&inote_4=(120){4}${body},E`, 4);
  const notes = buildPlayables(chart, chartTiming(chart));
  const sounds: string[] = [];
  const consumed: string[] = [];
  const judge = new JudgeSession(notes, {
    layout: () => ({ cx: 180, cy: 200, radius: 150 }),
    input: { isHeld: () => false, isAreaHeld: () => false },
    hooks: { onConsume: note => consumed.push(note.kind), onSound: sound => sounds.push(sound) },
    useEx,
  }, 0.5);
  return { judge, consumed, sounds };
}

test("demo plays heads, sustains holds and traces parallel slides through ordinary judgment", () => {
  const { judge, consumed, sounds } = session("1,2h[4:1],C,Ch[4:1],3b-7[4:1]*-5b[4:1]");
  judge.lateSec = 0.05;
  judge.advanceDemo(-0.2);
  expect(judge.dxScore).toBe(0);
  judge.advanceDemo(0.2);
  expect(consumed).toEqual(["tap"]);
  judge.advanceDemo(0.9);
  expect(consumed).toEqual(["tap"]);
  expect(sounds).toEqual(["tap", "hold"]);
  // Skip several frames like a throttled browser. Actual holds/traces must still settle once.
  judge.advanceDemo(3.5);
  judge.advanceDemo(6);
  expect(consumed).toEqual(["tap", "hold", "touch", "touch-hold", "slide-head", "slide", "slide"]);
  expect(sounds).toEqual(["tap", "hold", "touch", "touch", "break", "slide", "slide"]);
  expect(judge.counts).toEqual({ critical: 7, perfect: 0, great: 0, good: 0, miss: 0 });
  expect(judge.achievement()).toBeCloseTo(101);
  expect(judge.settled).toBe(true);
});

test("practice EX upgrades a successful button head, not a missed note or an unheld tail", () => {
  const { judge } = session("1x,2xh[4:1],3x", true);
  judge.advance(0, 0);
  judge.pressButton(1, 0.065);
  judge.advance(0.5, 0);
  judge.pressButton(2, 0.565);
  judge.advance(1.2, 0);
  expect(judge.counts).toEqual({ critical: 1, perfect: 0, great: 0, good: 1, miss: 1 });

  const ranked = session("1x").judge;
  ranked.advance(0, 0);
  ranked.pressButton(1, 0.065);
  expect(ranked.counts.great).toBe(1);
});

test("a hard practice boundary counts unfinished notes once without awarding them credit", () => {
  const { judge, consumed } = session("1,2");
  judge.advance(0, 0);
  judge.pressButton(1, 0);
  judge.finishSegment();
  judge.finishSegment();
  expect(consumed).toEqual(["tap", "tap"]);
  expect(judge.counts).toEqual({ critical: 1, perfect: 0, great: 0, good: 0, miss: 1 });
  expect(judge.settled).toBe(true);
});

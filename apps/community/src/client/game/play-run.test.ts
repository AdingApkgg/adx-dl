import { describe, expect, test } from "bun:test";
import { applyPlayRun, canFinishRun, preparePlayChart, resolvePlayDifficulty, runLeadIn, visualTime } from "./play-run";
import { normalizePlayRunOptions } from "./play-run-options";

describe("wm run options", () => {
  test("keeps only an unmodified, full manual run ranked", () => {
    expect(normalizePlayRunOptions(undefined, 45)).toEqual({ mode: "ranked", startSec: 0, playbackRate: 1, mods: { allBreak: false, allEx: false, slideHeads: true, slideTracks: true } });
    expect(normalizePlayRunOptions({ mode: "practice" }).mode).toBe("practice");
    expect(normalizePlayRunOptions({ mode: "demo", playbackRate: 0.75 }).mode).toBe("demo");
    for (const run of [{ startSec: 1 }, { endSec: 45 }, { playbackRate: 0.75 }, { playbackRate: NaN }, { mods: { allBreak: true } }, { mods: { allEx: true } }, { mods: { slideHeads: false } }, { mods: { slideTracks: false } }]) {
      expect(normalizePlayRunOptions({ ...run, mode: "ranked" }, 45).mode).toBe("practice");
    }
  });

  test("bounds rates and seeks without turning an invalid custom request into ranked", () => {
    expect(normalizePlayRunOptions({ startSec: 5, endSec: 30, playbackRate: 9 }, 20)).toMatchObject({ startSec: 5, endSec: 20, playbackRate: 2 });
    expect(normalizePlayRunOptions({ startSec: 7, endSec: 3, playbackRate: Infinity })).toMatchObject({ startSec: 7, playbackRate: 1, mode: "practice" });
    expect(normalizePlayRunOptions({ startSec: NaN, endSec: NaN }).endSec).toBeUndefined();
    expect(normalizePlayRunOptions({ startSec: 20 }, 20).startSec).toBe(19.9);
    expect(normalizePlayRunOptions({ playbackRate: 0.001 }).playbackRate).toBe(0.25);
  });
});

const maidata = "&title=Demo\n&first=-0.250\n&inote_4=(120){4}1,,,E\n";

describe("wm run preparation", () => {
  test("uses the requested published difficulty or falls back to the first available one", () => {
    const rows = [{ difficulty: 3, previewSupported: false }, { difficulty: 4, previewSupported: true }, { difficulty: 5, previewSupported: true }] as const;
    expect(resolvePlayDifficulty(rows, "5")).toBe(5);
    expect(resolvePlayDifficulty(rows, "3")).toBe(4);
    expect(resolvePlayDifficulty(rows, "04")).toBe(4);
    expect(resolvePlayDifficulty([], null)).toBeNull();
  });

  test("keeps source notes shared with wm and leaves time to approach the first note before the track starts", () => {
    const { chart, notes } = preparePlayChart(maidata, 4);
    expect(notes[0]?.src).toBe(chart.notes[0]);
    expect(notes[0]?.time).toBeCloseTo(-0.25);
    const settings = { offsetMs: -100, judgeA: -1 };
    expect(visualTime(1, { offsetMs: 100, judgeA: 2 })).toBeCloseTo(0.8666667);
    expect(visualTime(runLeadIn(notes[0]!.time, settings), settings)).toBeLessThan(notes[0]!.time - 1);
    expect(visualTime(7, { offsetMs: 100, judgeA: 0 }, 2)).toBeCloseTo(6.8);
    expect(runLeadIn(10, { offsetMs: 0, judgeA: 0 }, 0.5, 10)).toBeCloseTo(9.25);
  });

  test("rejects a chart with no scoreable notes or an offset outside the run budget", () => {
    expect(() => preparePlayChart("&inote_4=(120){4},,,E", 4)).toThrow();
    expect(() => preparePlayChart(maidata.replace("-0.250", "-3600"), 4)).toThrow();
    expect(() => preparePlayChart(maidata.replace("-0.250", "86400"), 4)).toThrow();
  });

  test("keeps only whole targets in the segment, including independent split-slide paths", () => {
    const source = preparePlayChart("&inote_4=(120){4}1,2h[4:4],3b-7[0.25##0.5]*-5b[0.25##1.5],4,E", 4);
    const selected = applyPlayRun(source, normalizePlayRunOptions({ startSec: 0.5, endSec: 2.1 }));
    expect(selected.notes.map(({ kind, button, time }) => [kind, button, time])).toEqual([["slide-head", 3, 1], ["slide", 3, 1], ["tap", 4, 1.5]]);
    expect(selected.chart.notes).not.toBe(source.chart.notes);
    expect(selected.notes[1]?.src).toMatchObject({ allSlideBreaks: [false], allDurationMs: [500] });
    expect(source.notes.filter(note => note.kind === "slide")).toHaveLength(2);
    for (const note of selected.notes) expect(selected.chart.notes).toContain(note.src);
    expect(applyPlayRun(source, normalizePlayRunOptions({ endSec: 1 })).notes.map(note => note.button)).toEqual([1]);
  });

  test("keeps slide heads and tracks independently and reflects Break/EX in the rendered chart", () => {
    const source = preparePlayChart("&inote_4=(120){4}1,2h[4:1],C,3-7[4:1],E", 4);
    const heads = applyPlayRun(source, normalizePlayRunOptions({ mods: { allBreak: true, allEx: true, slideTracks: false } }));
    expect(heads.notes.map(({ kind, isBreak, isEx }) => [kind, isBreak, isEx])).toEqual([
      ["tap", true, true], ["hold", true, true], ["touch", false, false], ["slide-head", true, true],
    ]);
    expect(heads.notes[0]?.src).toMatchObject({ type: "break", isEx: true });
    expect(heads.chart.notes.find(note => note.type === "hold-end")).toMatchObject({ isBreakHold: true, isEx: true });
    expect(heads.notes.at(-1)?.src).toMatchObject({ isStartBreak: true, isHeadless: false, allSlideSegments: [] });
    const tracks = applyPlayRun(source, normalizePlayRunOptions({ mods: { allBreak: true, slideHeads: false } }));
    expect(tracks.notes.map(note => note.kind)).toEqual(["tap", "hold", "touch", "slide"]);
    expect(tracks.notes.at(-1)?.src).toMatchObject({ isHeadless: true, allSlideBreaks: [true] });
    expect(source.notes[0]?.src.type).toBe("tap");
    expect(applyPlayRun(source, normalizePlayRunOptions({ playbackRate: 0.5 }))).toBe(source);
  });

  test("keeps the music playing through its outro and gives the final judgment time to display", () => {
    expect(canFinishRun(16, 35, 15)).toBe(false);
    expect(canFinishRun(35, 35, 15)).toBe(true);
    expect(canFinishRun(36.6, 35, 36)).toBe(false);
    expect(canFinishRun(37, 35, 36)).toBe(true);
  });
});

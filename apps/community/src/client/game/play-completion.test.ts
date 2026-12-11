import { expect, test } from "bun:test";
import { completePlay } from "./play-completion";
import type { PlayResult } from "./wm-player";

const result: PlayResult = {
  interrupted: false,
  record: {
    id: "run", ruleVersion: "c2ed50a", chartId: "chart", versionId: "version", difficulty: 5, title: "Song", at: 10,
    achievement: 101, clear: "AP+", combo: 1, notes: 1, dxScore: 3, dxMax: 3,
    counts: { critical: 1, perfect: 0, great: 0, good: 0, miss: 0 }, early: 0, late: 0, averageMs: 0,
  },
  timing: { fast: 0, late: 0, onTime: 1, avgMs: 0, stdDevMs: 0, count: 1 },
  histogram: { minMs: -1, maxMs: 1, bins: [0, 1, 0], count: 1, underflow: 0, overflow: 0 },
};

test("a complete run reports chart-only activity separately from saving the result", async () => {
  const calls: unknown[] = [];
  const saved = await completePlay(result, {
    report: async (summary) => { calls.push(summary); throw new Error("rate limited"); },
    save: async (record) => { calls.push(record); },
  });
  expect(saved).toBe(true);
  expect(calls).toEqual([{ publicId: "chart", versionId: "version", difficulty: 5 }, result.record]);
});

test("practice does not report activity or save scores", async () => {
  const reject = () => { throw new Error("practice must not perform side effects"); };
  expect(await completePlay({ ...result, interrupted: true }, { report: reject, save: reject })).toBe(false);
});

test("the same record can retry saving without counting a second play", async () => {
  let reports = 0;
  let saves = 0;
  const hooks = {
    report: async () => { reports++; },
    save: async () => { if (++saves === 1) throw new Error("offline"); },
  };
  await expect(completePlay(result, hooks)).rejects.toThrow("offline");
  expect(await completePlay(result, hooks, { retry: true })).toBe(true);
  expect([reports, saves]).toEqual([1, 2]);
});

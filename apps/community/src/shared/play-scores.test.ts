import { expect, test } from "bun:test";
import { type PlayRecord, playRecordInputSchema, playRecordSchema, playScoreHistoryQuerySchema, playScoreQuerySchema, playScoreSubmitSchema } from "./play-scores";

const versionId = "6a3bbec7-173f-41f0-93cd-bbc335c53d08";
const id = "6a3bbec7-173f-41f0-93cd-bbc335c53d09";
const record: PlayRecord = { id, chartId: "123", versionId, difficulty: 4, ruleVersion: "b71c722", title: "Example", at: 1, achievement: 101 + 1e-10,
  clear: "AP+", dxScore: 3, dxMax: 3, combo: 1, notes: 1, counts: { critical: 1, perfect: 0, great: 0, good: 0, miss: 0 },
  early: 0, late: 0, averageMs: null };

test("accepts a complete browser record, rejects out-of-bounds or inconsistent statistics and raw data", () => {
  expect(playRecordSchema.parse(record)).toEqual({ ...record, ruleVersion: "b71c722" });
  for (const patch of [
    { achievement: Infinity }, { achievement: 101.0001 }, { dxScore: 2 }, { dxMax: 5 }, { combo: 2 }, { combo: 0.5 },
    { early: 1, late: 1 }, { averageMs: NaN }, { difficulty: "4" }, { notes: 0 }, { chartId: "001" },
    { counts: { ...record.counts, critical: 0 } }, { inputEvents: [] }, { interrupted: true },
  ]) expect(playRecordSchema.safeParse({ ...record, ...patch }).success).toBe(false);
});

test("queries require a complete exact PB scope; publication accepts only a run reference", () => {
  expect(playScoreQuerySchema.parse({ versionId, difficulty: "4" })).toEqual({ versionId, difficulty: 4, ruleVersion: "b71c722" });
  expect(playScoreQuerySchema.parse({ versionId, difficulty: "4", ruleVersion: "c2ed50a" }).ruleVersion).toBe("c2ed50a");
  expect(playRecordSchema.parse({ ...record, ruleVersion: undefined }).ruleVersion).toBe("b71c722");
  expect(playRecordInputSchema.parse({ ...record, ruleVersion: undefined }).ruleVersion).toBeUndefined();
  expect(playScoreHistoryQuerySchema.parse({})).toEqual({});
  expect(playScoreHistoryQuerySchema.parse({ chartId: "123", versionId, difficulty: "4" })).toEqual({ chartId: "123", versionId, difficulty: "4" });
  for (const patch of [{ versionId }, { chartId: "123", difficulty: "4" }, { difficulty: "4" }, { chartId: "xxx" }]) {
    expect(playScoreHistoryQuerySchema.safeParse(patch).success).toBe(false);
  }
  expect(playScoreQuerySchema.safeParse({ versionId, difficulty: "04" }).success).toBe(false);
  const publication = { versionId, difficulty: 4, runId: id };
  expect(playScoreSubmitSchema.parse(publication)).toEqual({ ...publication, ruleVersion: "b71c722" });
  expect(playScoreSubmitSchema.safeParse({ ...publication, achievement: 101 }).success).toBe(false);
});

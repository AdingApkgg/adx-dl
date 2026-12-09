import { expect, test } from "bun:test";
import { playSettingsBackupSchema } from "./play-settings-backup";

const settings = { speed: 6.5, volume: 63, hitVolume: 47, guideVolume: 4, brightness: 28, line: "noLine" as const, feedback: false };

test("accepts the full portable settings snapshot including zero and fractional values", () => {
  expect(playSettingsBackupSchema.parse(settings)).toEqual(settings);
  const minimum = { speed: 1, volume: 0, hitVolume: 0, guideVolume: 0, brightness: 0, line: "blind" as const, feedback: true };
  expect(playSettingsBackupSchema.parse(minimum)).toEqual(minimum);
  const maximum = { speed: 10, volume: 100, hitVolume: 100, guideVolume: 100, brightness: 40, line: "simple" as const, feedback: false };
  expect(playSettingsBackupSchema.parse(maximum)).toEqual(maximum);
});

test("rejects partial snapshots, unknown/device fields, coercion and out-of-range values", () => {
  for (const patch of [
    { offsetMs: 0 }, { judgeA: 0 }, { judgeB: 0 }, { panelButtons: false }, { panelPermissions: true },
    { userId: "other" }, { settings }, { speed: undefined }, { speed: 0.9 }, { speed: 10.1 }, { speed: "6.5" },
    { volume: 101 }, { hitVolume: -1 }, { guideVolume: Infinity }, { brightness: 40.1 }, { line: "unknown" }, { feedback: 0 },
  ]) expect(playSettingsBackupSchema.safeParse({ ...settings, ...patch }).success).toBe(false);
});

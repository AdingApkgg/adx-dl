import { describe, expect, test } from "bun:test";
import { readPlayCalibrationOutput } from "./play-calibration-clock";
import { PLAY_CALIBRATION, PlayCalibrationTake } from "./play-calibration";

const start = 2;
const beatAt = (beat: number, deltaMs = 0) => start + (PLAY_CALIBRATION.warmupBeats + beat) * PLAY_CALIBRATION.interval + deltaMs / 1000;

function tapOffsets(take: PlayCalibrationTake, values: readonly number[], from = 0) {
  values.forEach((deltaMs, index) => { take.tap(beatAt(from + index, deltaMs), "keyboard"); });
}

const steady = [30, 27, 34, 29, 32, 30, 31, 32, 26, 31, 29, 29, 32, 90, 28, 30];

describe("follow-beat validation", () => {
  test("uses an absolute, signed median without adding the current settings", () => {
    const late = new PlayCalibrationTake(start);
    tapOffsets(late, steady);
    expect(late.finish()).toEqual({ kind: "result", offsetMs: 30, used: 15 });

    const early = new PlayCalibrationTake(start);
    tapOffsets(early, Array(16).fill(-24));
    expect(early.finish()).toEqual({ kind: "result", offsetMs: -24, used: 16 });
  });

  test("ignores warm-up, non-finite times, replays, and extra presses within a beat", () => {
    const take = new PlayCalibrationTake(start);
    take.tap(beatAt(-1, 30), "pointer");
    take.tap(NaN, "pointer");
    take.tap(Infinity, "pointer");
    take.tap(beatAt(0, 30), "keyboard");
    take.tap(beatAt(0, 30), "keyboard");
    take.tap(beatAt(0, 90), "keyboard");
    tapOffsets(take, Array(11).fill(30), 1);
    expect(take.count).toBe(12);
    expect(take.finish()).toEqual({ kind: "rejected", reason: "samples" });
  });

  test("requires coverage in both halves and does not pool different input methods", () => {
    const take = new PlayCalibrationTake(start);
    tapOffsets(take, Array(8).fill(25));
    tapOffsets(take, Array(4).fill(25), 12);
    expect(take.finish()).toEqual({ kind: "rejected", reason: "samples" });

    const mixed = new PlayCalibrationTake(start);
    tapOffsets(mixed, Array(8).fill(25));
    for (let i = 8; i < 16; i++) mixed.tap(beatAt(i, 25), "pointer");
    expect(mixed.finish()).toEqual({ kind: "rejected", reason: "samples" });
  });

  test("rejects an unstable take, offbeat taps and rhythmic mashing", () => {
    const split = new PlayCalibrationTake(start);
    tapOffsets(split, Array.from({ length: 16 }, (_, i) => i % 2 ? -80 : 80));
    expect(split.finish()).toEqual({ kind: "rejected", reason: "unstable" });

    const offbeat = new PlayCalibrationTake(start);
    tapOffsets(offbeat, Array(15).fill(300));
    expect(offbeat.count).toBe(0);
    expect(offbeat.finish()).toEqual({ kind: "rejected", reason: "samples" });

    const mash = new PlayCalibrationTake(start);
    for (let i = 0; i < 16; i++) {
      mash.tap(beatAt(i, 10), "keyboard");
      mash.tap(beatAt(i, 35), "keyboard");
    }
    expect(mash.finish()).toEqual({ kind: "rejected", reason: "unstable" });
  });
});

describe("calibration output time", () => {
  const audioClock = {
    currentTime: 2,
    getOutputTimestamp: () => ({ contextTime: 1.8, performanceTime: 4_950 }),
    outputLatency: 0.04,
    baseLatency: 0.02,
  };

  test("projects the event itself on the speaker clock, not the handler or render time", () => {
    const mapped = readPlayCalibrationOutput(audioClock, 5_000, 4_980);
    expect(mapped?.time).toBeCloseTo(1.83);
    expect(mapped?.source).toBe("timestamp");
    expect(readPlayCalibrationOutput(audioClock, 5_000, 4_500)).toBeNull();
    expect(readPlayCalibrationOutput(audioClock, 5_000, 5_040)).toBeNull();
  });

  test("rejects unusable timestamps and uses only a reported latency estimate", () => {
    for (const timestamp of [
      () => ({ contextTime: 0, performanceTime: 0 }),
      () => ({ contextTime: 1.8, performanceTime: 4_000 }),
      () => ({ contextTime: 100, performanceTime: 4_999 }),
      () => { throw new Error("not available"); },
    ]) {
      const fallback = readPlayCalibrationOutput({ ...audioClock, getOutputTimestamp: timestamp }, 5_000, 4_980);
      expect(fallback?.time).toBeCloseTo(1.94);
      expect(fallback?.source).toBe("latency");
    }
    expect(readPlayCalibrationOutput({ currentTime: 2 }, 5_000)).toBeNull();
    expect(readPlayCalibrationOutput({ currentTime: 2, outputLatency: NaN, baseLatency: 0.02 }, 5_000)?.time).toBeCloseTo(1.98);
    expect(readPlayCalibrationOutput({ ...audioClock, currentTime: NaN }, 5_000)).toBeNull();
  });

  test("does not silently switch away from the take's chosen clock", () => {
    expect(readPlayCalibrationOutput({ currentTime: 2, outputLatency: 0.04 }, 5_000, 5_000, "timestamp")).toBeNull();
    expect(readPlayCalibrationOutput(audioClock, 5_000, 5_000, "latency")?.time).toBeCloseTo(1.96);
  });
});

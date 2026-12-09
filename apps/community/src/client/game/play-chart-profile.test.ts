import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { applyPlayChartProfile, readPlayChartProfile, savePlayChartProfile } from "./play-chart-profile";
import { DEFAULT_PLAY_SETTINGS } from "./play-storage";

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const entries = new Map<string, string>();
function setStorage(value: Pick<Storage, "getItem" | "setItem" | "removeItem">) {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value });
}

beforeEach(() => {
  entries.clear();
  setStorage({
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: key => { entries.delete(key); },
  });
});

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

describe("chart play profiles", () => {
  test("isolates chart, version and difficulty, including delimiters within IDs", () => {
    expect(savePlayChartProfile("a:b", "c", 1, { offsetMs: -22 })).toBe(true);
    expect(savePlayChartProfile("a", "b:c", 1, { volume: 0 })).toBe(true);
    expect(savePlayChartProfile("a:b", "c", 7, { offsetMs: 18, volume: 20 })).toBe(true);
    expect(readPlayChartProfile("a:b", "c", 1)).toEqual({ offsetMs: -22 });
    expect(readPlayChartProfile("a", "b:c", 1)).toEqual({ volume: 0 });
    expect(readPlayChartProfile("a:b", "c", 7)).toEqual({ offsetMs: 18, volume: 20 });
    expect(readPlayChartProfile("a:b", "new-version", 1)).toBeNull();
    expect(readPlayChartProfile("a:b", "c", 4)).toBeNull();
    expect(savePlayChartProfile("a:b", "c", 7, null)).toBe(true);
    expect(readPlayChartProfile("a:b", "c", 7)).toBeNull();
    expect(readPlayChartProfile("a:b", "c", 1)).toEqual({ offsetMs: -22 });
  });

  test("stores only finite offsets and music volume and respects shared bounds", () => {
    const extra = { offsetMs: -900, volume: 403, hitVolume: 0 };
    expect(savePlayChartProfile("chart", "version", 4, extra)).toBe(true);
    expect(readPlayChartProfile("chart", "version", 4)).toEqual({ offsetMs: -250, volume: 100 });
    expect(savePlayChartProfile("chart", "version", 4, { offsetMs: Infinity, volume: 0 })).toBe(true);
    expect(readPlayChartProfile("chart", "version", 4)).toEqual({ volume: 0 });
    expect(savePlayChartProfile("chart", "version", 4, {})).toBe(true);
    expect(entries.size).toBe(0);
    expect(savePlayChartProfile("", "version", 4, { volume: 1 })).toBe(false);
    expect(savePlayChartProfile("chart", "version", 0, { volume: 1 })).toBe(false);
    expect(savePlayChartProfile("chart", "version", 8, { volume: 1 })).toBe(false);
  });

  test("falls back safely for corrupt reads and reports denied writes", () => {
    setStorage({ getItem: () => "{broken", setItem: () => { throw new Error("denied"); }, removeItem: () => { throw new Error("denied"); } });
    expect(readPlayChartProfile("chart", "version", 1)).toBeNull();
    expect(savePlayChartProfile("chart", "version", 1, { volume: 0 })).toBe(false);
    expect(savePlayChartProfile("chart", "version", 1, null)).toBe(false);
  });

  test("replaces only present fields (including zero), without mutating globals", () => {
    const globals = Object.freeze({ ...DEFAULT_PLAY_SETTINGS, offsetMs: 30, volume: 72, judgeA: -1, hitVolume: 43 });
    expect(applyPlayChartProfile(globals, { offsetMs: 0 })).toEqual({ ...globals, offsetMs: 0 });
    expect(applyPlayChartProfile(globals, { volume: 0 })).toEqual({ ...globals, volume: 0 });
    expect(applyPlayChartProfile(globals, { offsetMs: -300, volume: NaN })).toEqual({ ...globals, offsetMs: -250 });
    expect(applyPlayChartProfile(globals, null)).toEqual(globals);
    expect(applyPlayChartProfile(globals, null)).not.toBe(globals);
  });
});

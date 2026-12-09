import { describe, expect, spyOn, test } from "bun:test";
import { NoteRenderer, type RenderContext, SlideRenderer, type SlideNote, type SlideSegment, TouchRenderer } from "@lxns-network/maimai-chart-engine";
import {
  DEFAULT_PLAY_APPEARANCE,
  loadPlayAppearance,
  normalizePlayAppearance,
  savePlayAppearance,
  toPlayNoteAppearance,
} from "./play-appearance-storage";

function createStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

const custom = {
  skin: "contrast", tapScale: 1.2, touchScale: 0.83, slideScale: 1.1,
} as const;
const noteTiming = { timingMs: 1000, timing: 1, bpm: 120, measure: 1, positionInMeasure: 0, scale: 1 };

describe("on-device note appearance", () => {
  test("persists the skin and independent scales without touching game settings or copying other fields", () => {
    const storage = createStorage();
    storage.setItem("adxc-play-settings-v1", '{"speed":8}');
    const edited = { ...custom, accountId: "not a display preference" };
    expect(savePlayAppearance(edited, storage)).toBe(true);
    expect(loadPlayAppearance(storage)).toEqual(custom);
    expect(storage.values.get("adxc-play-settings-v1")).toBe('{"speed":8}');
    expect([...storage.values.values()].some(value => value.includes("accountId"))).toBe(false);
    expect(savePlayAppearance(DEFAULT_PLAY_APPEARANCE, storage)).toBe(true);
    expect(loadPlayAppearance(storage)).toEqual(DEFAULT_PLAY_APPEARANCE);
  });

  test("validates stored data and falls back safely when storage is denied", () => {
    expect(normalizePlayAppearance({ skin: "custom", tapScale: 4, touchScale: 0.2, slideScale: "0.95" })).toEqual({
      skin: "classic", tapScale: 1.25, touchScale: 0.75, slideScale: 1,
    });
    expect(normalizePlayAppearance({ ...custom, tapScale: NaN, slideScale: 1.102 })).toEqual({
      ...custom, tapScale: 1, slideScale: 1.1,
    });
    expect(loadPlayAppearance({ getItem: () => "{broken" })).toEqual(DEFAULT_PLAY_APPEARANCE);
    expect(loadPlayAppearance({ getItem: () => { throw new Error("denied"); } })).toEqual(DEFAULT_PLAY_APPEARANCE);
    expect(savePlayAppearance(custom, { setItem: () => { throw new Error("denied"); } })).toBe(false);
  });

  test("touch draw commands scale around the existing sensor, not the screen or tap size", () => {
    const transforms: Array<[string, number, number]> = [];
    const ctx = {
      save() {}, restore() {}, beginPath() {}, arc() {}, fill() {}, stroke() {},
      translate: (x: number, y: number) => transforms.push(["translate", x, y]),
      scale: (x: number, y: number) => transforms.push(["scale", x, y]),
      fillStyle: "",
    };
    const renderer = new TouchRenderer({
      ctx, centerX: 300, centerY: 300, radius: 300, hiSpeed: 1, baseApproachTimeMs: 1000,
      config: { mirrorMode: "none" }, noteAppearance: toPlayNoteAppearance(custom),
    } as unknown as RenderContext);
    const drawCommands: NonNullable<Parameters<TouchRenderer["renderTouch"]>[4]> = [];
    renderer.renderTouch({ ...noteTiming, type: "touch", position: "A1" }, 0, 900, false, drawCommands);
    const center = renderer.getTouchPosition("A1");
    expect(drawCommands[0]?.position).toBe("A1");
    drawCommands[0]?.draw("center");
    expect(transforms).toEqual([
      ["translate", center.x, center.y], ["scale", 0.83, 0.83], ["translate", -center.x, -center.y],
    ]);
    expect(ctx.fillStyle).toBe("#aefcff");
  });

  test("normal and Wi-Fi slide stars change size and color without moving, and keep simultaneous colors", () => {
    const context = {
      ctx: { save() {}, restore() {} }, centerX: 300, centerY: 300, radius: 300,
      config: { mirrorMode: "none" },
    } as unknown as RenderContext;
    const renderer = new SlideRenderer(context, new NoteRenderer(context));
    const draw = spyOn(renderer, "drawStar").mockImplementation(() => {});
    for (const type of ["-", "w"] as const) {
      const segments: SlideSegment[] = [{ type, startPos: 1, endPos: 5 }];
      const note: SlideNote = {
        ...noteTiming, type: "slide", position: 1, duration: 2, durationMs: 1000,
        delayMs: 400, slideSegments: segments,
      };
      renderer.updateContext({ noteAppearance: {} });
      draw.mockClear();
      renderer.renderSlideStar(note, 0.5, segments, 0, 1600, false);
      const before = [...draw.mock.calls];
      renderer.updateContext({ noteAppearance: toPlayNoteAppearance(custom) });
      draw.mockClear();
      renderer.renderSlideStar(note, 0.5, segments, 0, 1600, false);
      expect(draw.mock.calls).toHaveLength(type === "w" ? 3 : 1);
      expect(draw.mock.calls.map(([x, y]) => [x, y])).toEqual(before.map(([x, y]) => [x, y]));
      draw.mock.calls.forEach(([, , size, color], index) => {
        expect(size).toBeCloseTo(before[index]![2] * 1.1);
        expect(color).toBe("#b9f98a");
      });
      draw.mockClear();
      renderer.renderSlideStar(note, 0.5, segments, 0, 1600, true);
      expect(draw.mock.calls[0]?.[3]).not.toBe("#b9f98a");
    }
  });

  test("maps skin colors and each size to renderer-only overrides", () => {
    expect(toPlayNoteAppearance(DEFAULT_PLAY_APPEARANCE)).toEqual({});
    expect(toPlayNoteAppearance({ ...DEFAULT_PLAY_APPEARANCE, touchScale: 0.88 })).toEqual({ touch: { scale: 0.88 } });
    expect(toPlayNoteAppearance(custom)).toEqual({
      tap: { color: "#fff3a3", scale: 1.2 },
      hold: { color: "#ffb9e6" },
      touch: { color: "#aefcff", scale: 0.83 },
      slide: { color: "#b9f98a", scale: 1.1 },
    });
  });
});

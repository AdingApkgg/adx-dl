import { describe, expect, test } from "bun:test";
import { HoldRenderer, normalizeNoteAppearance, NoteRenderer, type RenderContext } from "../src";

describe("display-only note appearance", () => {
  test("bounds each family independently and strips non-palette values", () => {
    expect(normalizeNoteAppearance({ tap: { color: "#A2B3C4", scale: 2 }, hold: { scale: 0 },
      touch: { color: "url(https://example.invalid/image)", scale: 1.2 },
      slide: { color: "#12559e", scale: Infinity }, other: { scale: 1.1 } })).toEqual({
        tap: { color: "#a2b3c4", scale: 1.25 }, hold: { scale: 0.75 }, touch: { scale: 1.2 },
        slide: { color: "#12559e" },
      });
    expect(normalizeNoteAppearance({ tap: { scale: 1 }, hold: null })).toEqual({});
  });

  test("hold scales around its existing endpoints and tap size does not drive it", () => {
    const point = { x: 100, y: 100, scale: 1, visible: true };
    const end = { ...point, x: 70, y: 70 };
    function tip(scale: number) {
      const points: number[][] = [];
      const renderer = new HoldRenderer({ radius: 300, noteAppearance: { tap: { scale: 1.25 }, hold: { scale } },
        config: { mirrorMode: "none" }, ctx: {
          save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {}, lineTo() {}, arc() {},
          moveTo: (...args: number[]) => points.push(args), createLinearGradient: () => ({ addColorStop() {} }),
        } } as unknown as RenderContext);
      renderer.renderHold(point, end, 1, ["#ff0000", "#aa0000"]);
      return Math.hypot((points[0]?.[0] ?? 0) - point.x, (points[0]?.[1] ?? 0) - point.y);
    }
    expect(tip(1.25) / tip(1)).toBeCloseTo(1.25);
  });

  test("tap timing and coordinates are invariant under a custom tap size", () => {
    const context = { centerX: 300, centerY: 300, radius: 300, hiSpeed: 1, baseApproachTimeMs: 1000,
      config: { mirrorMode: "none" } } as RenderContext;
    const renderer = new NoteRenderer(context);
    const note = { type: "tap", position: 1, timingMs: 1000, timing: 1, bpm: 120 } as const;
    const before = renderer.calculateNotePosition(note, 0, 900);
    renderer.updateContext({ noteAppearance: { tap: { scale: 1.25 } } });
    expect(renderer.calculateNotePosition(note, 0, 900)).toEqual(before);
  });
});

import { expect, test } from "bun:test";
import { CABINET_SECTORS, cabinetLight } from "./play-cabinet";

test("eight contiguous sectors align clockwise around the judgment ring", () => {
  expect(CABINET_SECTORS).toHaveLength(8);
  expect(CABINET_SECTORS.map(({ lane }) => lane)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(CABINET_SECTORS[0]?.center).toBe(-3 * Math.PI / 8);
  expect(CABINET_SECTORS[7]?.center).toBe(11 * Math.PI / 8);
});

test("manual hold is stable; brief judgment hue respects reduced motion and expiry", () => {
  const flash = { color: "#f4f789", until: 200 };
  expect(cabinetLight(false, flash, 120, false)).toEqual({ color: flash.color, opacity: 0.5 });
  expect(cabinetLight(false, flash, 220, false)).toBeNull();
  expect(cabinetLight(false, flash, 120, true)).toBeNull();
  expect(cabinetLight(true, flash, 120, true)).toEqual({ color: "#9cf4e5", opacity: 0.9 });
});

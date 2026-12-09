import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { areaCenter, type Area } from "./areas";
import { type ButtonPress, InputManager } from "./input";

test("console edges enqueue at receipt time, without duplicating holds or synthesizing a B pad", () => {
  const input = new InputManager();
  input.captureLatency = true;
  const buttons: ButtonPress[] = [];
  input.onButtonPress = press => buttons.push(press);
  input.panelDown("A1", 0);
  input.panelDown("A1", 2);
  input.panelDown("C", 3.5);
  expect(input.isHeld(1)).toBe(true);
  expect(input.isAreaHeld("B1")).toBe(false);
  expect(input.isAreaHeld("C1")).toBe(true);
  expect(input.isAreaHeld("C2")).toBe(true);
  expect(buttons).toEqual([{ button: 1, source: "serial", at: 0, eventAt: 0 }]);
  expect(input.flushButtons()).toEqual([{
    value: 1, at: 0, timing: { source: "serial", eventAt: 0, receivedAt: expect.any(Number), queuedAt: expect.any(Number) },
  }]);
  expect(input.flushAreas().map(({ value, at }) => [value, at])).toEqual([["A1", 0], ["C", 3.5]]);
  input.panelUp("A1");
  expect(input.isHeld(1)).toBe(false);
  input.panelButtons = false;
  input.panelDown("A1", 4);
  expect(input.flushButtons()).toEqual([]);
  expect(input.flushAreas().map(({ value, at }) => [value, at])).toEqual([["A1", 4]]);
  expect(input.isAreaHeld("A1")).toBe(true);
  expect(input.isHeld(1)).toBe(false);
  input.clear();
  expect(input.isAreaHeld("A1")).toBe(false);
  expect(input.isAreaHeld("C1")).toBe(false);
});

test("serial, keyboard and pointer releases preserve the other sources' holds", async () => {
  const win = new Window();
  const canvas = win.document.createElement("canvas");
  const abort = new AbortController();
  const input = new InputManager();
  const changes: [Area, boolean][] = [];
  input.onAreaChange = (area, held) => changes.push([area, held]);
  const layout = { cx: 100, cy: 100, radius: 100 };
  const point = areaCenter("A1", layout);
  const key = (type: string) => win.dispatchEvent(new win.KeyboardEvent(type, { code: "KeyW" }));
  const pointer = (type: string) => canvas.dispatchEvent(new win.PointerEvent(type, { clientX: point.x, clientY: point.y, pointerId: 1 }));
  try {
    input.init(canvas as unknown as HTMLCanvasElement, () => layout, { signal: abort.signal });
    input.panelDown("A1", 1);
    key("keydown");
    pointer("pointerdown");
    input.panelUp("A1");
    key("keyup");
    expect(input.isHeld(1)).toBe(true);
    expect(changes.filter(([area]) => area === "A1").every(([, held]) => held)).toBe(true);
    input.panelDown("A1", 2);
    pointer("pointerup");
    expect(input.isHeld(1)).toBe(true);
    expect(changes.at(-1)).toEqual(["A1", true]);
    abort.abort();
    expect(input.isAreaHeld("A1")).toBe(false);
    expect(input.isHeld(1)).toBe(false);
    expect(changes.at(-1)).toEqual(["A1", false]);
    expect(input.flushButtons()).toEqual([]);
    expect(input.flushAreas()).toEqual([]);
  } finally {
    abort.abort();
    await win.happyDOM.close();
  }
});

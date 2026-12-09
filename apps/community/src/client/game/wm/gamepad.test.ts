import { expect, test } from "bun:test";
import { GamepadPoller, type GamepadSample, readGamepads } from "./gamepad";

function pad(index: number, buttons: boolean[], overrides: Partial<GamepadSample> = {}): GamepadSample {
  return { index, id: `simulated ${index}`, mapping: "", connected: true, buttons: buttons.map(pressed => ({ pressed })), ...overrides };
}

const map = [1, 0, null, 9];

test("gamepad opt-in uses only configured buttons, not analog values or axes", () => {
  const poller = new GamepadPoller();
  expect(poller.poll([pad(0, [false, true])], map, null)).toBe(0);
  expect(poller.poll([pad(0, [true, true, true])], map, null)).toBe(0b10);
  expect(poller.poll([pad(0, [true, false, true])], map, null)).toBe(0b10);
  expect(poller.poll([pad(0, [true, true, true])], map, null)).toBe(0b11);
  const analogOnly = pad(0, [false]);
  expect(poller.poll([{ ...analogOnly, buttons: [{ pressed: false, value: 0.9 } as GamepadButton] }], map, null)).toBe(0);
});

test("disconnect or replacement releases only that pad and a new pad starts unarmed", () => {
  const poller = new GamepadPoller();
  poller.poll([pad(0, [false, false]), null, pad(2, [false, false])], map, null);
  expect(poller.poll([pad(0, [true, true]), null, pad(2, [false, true])], map, null)).toBe(0b11);
  expect(poller.disconnect(0)).toBe(0b01);
  expect(poller.poll([pad(0, [true, true]), null, pad(2, [false, true])], map, null)).toBe(0b01);
  expect(poller.poll([pad(2, [false, true], { id: "replacement" })], map, null)).toBe(0);
  expect(poller.poll([pad(2, [false, false], { id: "replacement" })], map, null)).toBe(0);
  expect(poller.poll([pad(2, [false, true], { id: "replacement" })], map, null)).toBe(0b01);
  expect(poller.poll([pad(2, [false, true], { id: "replacement", connected: false })], map, null)).toBe(0);
});

test("selection uses the browser slot, not array position", () => {
  const poller = new GamepadPoller();
  poller.poll([pad(9, [false, false]), pad(2, [false, false])], map, 9);
  expect(poller.poll([pad(9, [false, false]), pad(2, [true, true])], map, 9)).toBe(0);
  expect(poller.poll([pad(9, [true, false]), pad(2, [true, true])], map, 9)).toBe(0b10);
});

test("browser API distinguishes blocked, unsupported, waiting and readable", () => {
  expect(readGamepads({}).status).toBe("unsupported");
  expect(readGamepads({ getGamepads() { throw new DOMException("Blocked", "SecurityError"); } }).status).toBe("blocked");
  expect(readGamepads({ getGamepads: () => [null, pad(1, [], { connected: false })] }).status).toBe("waiting");
  expect(readGamepads({ getGamepads: () => [null, pad(1, [])] }).status).toBe("ready");
});

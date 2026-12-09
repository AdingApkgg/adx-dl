import { afterEach, expect, test } from "bun:test";
import { DEFAULT_PLAY_CONTROLS, loadPlayControls, normalizePlayControls, savePlayControls } from "./play-controls";

const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
afterEach(() => {
  if (localStorageDescriptor) Object.defineProperty(globalThis, "localStorage", localStorageDescriptor);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

function stubStorage(descriptor: PropertyDescriptor) {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, ...descriptor });
}

test("external controls are opt-in with eight spoke defaults and ordinary keyboard parity", () => {
  expect(normalizePlayControls(undefined)).toEqual(DEFAULT_PLAY_CONTROLS);
  expect(DEFAULT_PLAY_CONTROLS).toEqual({
    keyboardEnabled: false,
    keyboardMap: ["KeyW", "KeyE", "KeyD", "KeyC", "KeyX", "KeyZ", "KeyA", "KeyQ"],
    gamepadEnabled: false,
    gamepadIndex: null,
    gamepadMap: [0, 1, 2, 3, 4, 5, 6, 7],
  });
});

test("options project valid, unique physical inputs and never turn on by coercion", () => {
  const input = {
    keyboardEnabled: "true", gamepadEnabled: true, gamepadIndex: -1,
    keyboardMap: [" Numpad4 ", "Numpad4", "Escape", "__proto__", "ShiftLeft", "Space", "Unidentified", "KeyF", "KeyG"],
    gamepadMap: [0, 0, 3.5, -1, "1", 127, 128, null, 6],
    surprise: true,
  };
  expect(normalizePlayControls(input)).toEqual({
    keyboardEnabled: false,
    keyboardMap: ["Numpad4", null, null, null, null, "Space", null, "KeyF"],
    gamepadEnabled: true,
    gamepadIndex: null,
    gamepadMap: [0, null, null, null, null, 127, null, null],
  });
  expect(normalizePlayControls({ gamepadIndex: 11 }).gamepadIndex).toBe(11);
  expect(normalizePlayControls({ gamepadMap: [] }).gamepadMap).toEqual(Array(8).fill(null));
});

test("controls persist synchronously in a separate versioned local key and only store normalized options", () => {
  const values = new Map<string, string>([["adxc-play-settings-v1", "unchanged"]]);
  stubStorage({ value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  const draft = {
    ...DEFAULT_PLAY_CONTROLS, keyboardEnabled: true, keyboardMap: ["Numpad4", "Numpad4"],
    gamepadEnabled: true, gamepadIndex: 2, gamepadMap: [null, 6], deviceId: "not part of the stored schema",
  };
  expect(loadPlayControls()).toEqual(DEFAULT_PLAY_CONTROLS);
  expect(savePlayControls(draft)).toBe(true);
  expect(JSON.parse(values.get("adxc-play-controls-v1") ?? "null")).toEqual(normalizePlayControls(draft));
  expect(values.get("adxc-play-settings-v1")).toBe("unchanged");
  expect(loadPlayControls()).toEqual(normalizePlayControls(draft));
});

test("malformed, missing or denied local storage cannot prevent default controls", () => {
  stubStorage({ value: undefined });
  expect(loadPlayControls()).toEqual(DEFAULT_PLAY_CONTROLS);
  expect(savePlayControls(DEFAULT_PLAY_CONTROLS)).toBe(false);
  stubStorage({ get() { throw new DOMException("Denied", "SecurityError"); } });
  expect(loadPlayControls()).toEqual(DEFAULT_PLAY_CONTROLS);
  expect(savePlayControls(DEFAULT_PLAY_CONTROLS)).toBe(false);
  stubStorage({ value: { getItem: () => "{", setItem() { throw new DOMException("Full", "QuotaExceededError"); } } });
  expect(loadPlayControls()).toEqual(DEFAULT_PLAY_CONTROLS);
  expect(savePlayControls(DEFAULT_PLAY_CONTROLS)).toBe(false);
});

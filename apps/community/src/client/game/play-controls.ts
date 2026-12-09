export const RING_SIZE = 8;
export const MAX_GAMEPAD_BUTTON = 127;
const CONTROLS_KEY = "adxc-play-controls-v1";

export type PlayControlsOptions = Readonly<{
  /** When disabled, keep the ordinary W/E/D/C/X/Z/A/Q bindings. */
  keyboardEnabled: boolean;
  /** Physical KeyboardEvent.code by spoke, starting at button 1. */
  keyboardMap: readonly (string | null)[];
  gamepadEnabled: boolean;
  /** Browser session slot, or null to read every visible gamepad. Not a device identifier. */
  gamepadIndex: number | null;
  /** Zero-based Gamepad.buttons index by spoke. Axes are intentionally not mapped. */
  gamepadMap: readonly (number | null)[];
}>;

export const DEFAULT_PLAY_CONTROLS: PlayControlsOptions = Object.freeze({
  keyboardEnabled: false,
  keyboardMap: Object.freeze(["KeyW", "KeyE", "KeyD", "KeyC", "KeyX", "KeyZ", "KeyA", "KeyQ"]),
  gamepadEnabled: false,
  gamepadIndex: null,
  gamepadMap: Object.freeze([0, 1, 2, 3, 4, 5, 6, 7]),
});

export function parseRingKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim();
  // Leave modifier keys, tab navigation, and the Escape pause shortcut alone.
  if (!/^[A-Z][A-Za-z0-9]{0,39}$/.test(code)
    || /^(?:Alt|Control|Meta|Shift)(?:Left|Right)$/.test(code)
    || ["Escape", "Tab", "Unidentified", "CapsLock"].includes(code)) return null;
  return code;
}

function gamepadIndex(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function gamepadButton(value: unknown): number | null {
  const index = gamepadIndex(value);
  return index !== null && index <= MAX_GAMEPAD_BUTTON ? index : null;
}

function normalizeMap<T>(value: unknown, defaults: readonly T[], parse: (item: unknown) => T | null): (T | null)[] {
  const source: readonly unknown[] = Array.isArray(value) ? value : defaults;
  const seen = new Set<T>();
  return Array.from({ length: RING_SIZE }, (_, index) => {
    const item = parse(source[index]);
    if (item === null || seen.has(item)) return null;
    seen.add(item);
    return item;
  });
}

export function normalizePlayControls(value: unknown): PlayControlsOptions {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    keyboardEnabled: source.keyboardEnabled === true,
    keyboardMap: normalizeMap(source.keyboardMap, DEFAULT_PLAY_CONTROLS.keyboardMap, parseRingKey),
    gamepadEnabled: source.gamepadEnabled === true,
    gamepadIndex: gamepadIndex(source.gamepadIndex),
    gamepadMap: normalizeMap(source.gamepadMap, DEFAULT_PLAY_CONTROLS.gamepadMap, gamepadButton),
  };
}

export function loadPlayControls(): PlayControlsOptions {
  try {
    const raw = globalThis.localStorage?.getItem(CONTROLS_KEY);
    if (raw != null) return normalizePlayControls(JSON.parse(raw));
  } catch {
    // Storage can be denied in embedded/private contexts or contain invalid JSON.
  }
  return DEFAULT_PLAY_CONTROLS;
}

export function savePlayControls(options: PlayControlsOptions): boolean {
  try {
    globalThis.localStorage.setItem(CONTROLS_KEY, JSON.stringify(normalizePlayControls(options)));
    return true;
  } catch {
    return false;
  }
}
import {
  NOTE_APPEARANCE_MAX_SCALE,
  NOTE_APPEARANCE_MIN_SCALE,
  type NoteAppearance,
  normalizeNoteAppearance,
} from "@lxns-network/maimai-chart-engine";

export type PlayAppearance = {
  skin: "classic" | "contrast";
  tapScale: number;
  touchScale: number;
  slideScale: number;
};

export const DEFAULT_PLAY_APPEARANCE: Readonly<PlayAppearance> = Object.freeze({
  skin: "classic",
  tapScale: 1,
  touchScale: 1,
  slideScale: 1,
});

// Deliberately separate from player settings and the account backup schema.
const STORAGE_KEY = "adxc-play-appearance-v1";
const CONTRAST_COLORS = { tap: "#fff3a3", hold: "#ffb9e6", touch: "#aefcff", slide: "#b9f98a" } as const;

type AppearanceStorage = Pick<Storage, "getItem" | "setItem">;

function normalizeScale(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  const clamped = Math.min(NOTE_APPEARANCE_MAX_SCALE, Math.max(NOTE_APPEARANCE_MIN_SCALE, value));
  return Math.round(clamped * 100) / 100;
}

export function normalizePlayAppearance(value: unknown): PlayAppearance {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_PLAY_APPEARANCE };
  const { skin, tapScale, touchScale, slideScale } = value as Record<string, unknown>;
  return {
    skin: skin === "contrast" ? "contrast" : "classic",
    tapScale: normalizeScale(tapScale),
    touchScale: normalizeScale(touchScale),
    slideScale: normalizeScale(slideScale),
  };
}

export function loadPlayAppearance(storage?: Pick<AppearanceStorage, "getItem">): PlayAppearance {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(STORAGE_KEY);
    if (raw != null) return normalizePlayAppearance(JSON.parse(raw));
  } catch {
    // Appearance is optional; blocked storage or malformed data must not prevent play.
  }
  return { ...DEFAULT_PLAY_APPEARANCE };
}

export function savePlayAppearance(appearance: PlayAppearance, storage?: Pick<AppearanceStorage, "setItem">): boolean {
  try {
    (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify(normalizePlayAppearance(appearance)));
    return true;
  } catch {
    return false;
  }
}

/** Produces display-only overrides; no gameplay options or identity fields cross this boundary. */
export function toPlayNoteAppearance(appearance: PlayAppearance): NoteAppearance {
  const { skin, tapScale, touchScale, slideScale } = normalizePlayAppearance(appearance);
  const colors = skin === "contrast" ? CONTRAST_COLORS : undefined;
  return normalizeNoteAppearance({
    tap: { scale: tapScale, color: colors?.tap },
    hold: { color: colors?.hold },
    touch: { scale: touchScale, color: colors?.touch },
    slide: { scale: slideScale, color: colors?.slide },
  });
}

import { useEffect } from "react";
import { create } from "zustand";

export const formats = { simai: "Simai", ma2: "MA2", json: "iNote JSON", sonolus: "Sonolus" } as const;
export type Format = keyof typeof formats;
const assets = ["maidata.txt", "track.mp3", "bg.png", "pv.mp4"];
const key = "inote-chart-download-v1";

export type Preferences = {
  format: Format;
  collection: boolean;
  files: string[];
  // null follows the entire song, including slots absent from previous songs.
  slots: number[] | null;
  single: number | null;
};

const defaults: Preferences = {
  format: "simai", collection: false,
  files: assets.slice(0, 3), slots: null, single: null,
};

function validSlot(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 7;
}

export function readPreferences(raw: string | null): Preferences {
  try {
    const p = JSON.parse(raw ?? "null");
    if (!p || typeof p !== "object") return defaults;
    const format: Format = typeof p.format === "string" && Object.hasOwn(formats, p.format) ? p.format : "simai";
    const files = Array.isArray(p.files) && p.files.every((name: string) => assets.includes(name))
      ? assets.filter(name => p.files.includes(name)) : defaults.files;
    const slots = Array.isArray(p.slots) && p.slots.every(validSlot) ? [...new Set<number>(p.slots)] : null;
    const single = validSlot(p.single) ? p.single : null;
    // Older cards remembered the TXT shortcut and separate single/ZIP modes.
    // Keep explicit multi-selections. Never infer a slot from a missing flag.
    const legacySingle = (format === "ma2" && p.ma2Zip === false) || (format === "json" && p.jsonZip === false);
    return {
      format, collection: p.collection === true, single,
      files: p.text === true ? ["maidata.txt"] : files,
      slots: slots ?? (legacySingle && single !== null ? [single] : null),
    };
  } catch {
    return defaults;
  }
}

// Keep the SSR snapshot deterministic. Only an explicit edit writes preferences,
// never the intersection of a saved selection with the current song.
const usePreferences = create<Preferences>(() => defaults);
export function useChartPreferences() {
  const prefs = usePreferences();
  useEffect(() => {
    try {
      const value = localStorage.getItem(key);
      if (value) usePreferences.setState(readPreferences(value));
    } catch { /* Storage is optional. */ }
  }, []);
  function update(patch: Partial<Preferences>) {
    usePreferences.setState(patch);
    try {
      localStorage.setItem(key, JSON.stringify(usePreferences.getState()));
    } catch { /* Keep the in-memory selection in private browsing. */ }
  }
  return [prefs, update] as const;
}

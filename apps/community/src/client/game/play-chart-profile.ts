import type { PlaySettings } from "./play-storage";

/** Absolute overrides; a missing field inherits the device's global setting. */
export type PlayChartProfile = Partial<Pick<PlaySettings, "offsetMs" | "volume">>;

export const PLAY_CHART_PROFILE_LIMITS = {
  offsetMs: { min: -250, max: 250 },
  volume: { min: 0, max: 100 },
} as const;

function profileKey(chartId: string, versionId: string, difficulty: number): string | null {
  if (!chartId.trim() || !versionId.trim() || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 7) return null;
  return `adxc-play-chart-profile-v1:${JSON.stringify([chartId, versionId, difficulty])}`;
}

function normalizeProfile(value: unknown): PlayChartProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  const result: PlayChartProfile = {};
  for (const key of ["offsetMs", "volume"] as const) {
    if (!Object.hasOwn(fields, key)) continue;
    const candidate = fields[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      const { min, max } = PLAY_CHART_PROFILE_LIMITS[key];
      result[key] = Math.min(max, Math.max(min, candidate));
    }
  }
  return result.offsetMs === undefined && result.volume === undefined ? null : result;
}

export function readPlayChartProfile(chartId: string, versionId: string, difficulty: number): PlayChartProfile | null {
  const key = profileKey(chartId, versionId, difficulty);
  if (!key) return null;
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw == null ? null : normalizeProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Saves the full scope's profile (not a patch). Null or no valid fields clears that scope only. */
export function savePlayChartProfile(chartId: string, versionId: string, difficulty: number, profile: PlayChartProfile | null): boolean {
  const key = profileKey(chartId, versionId, difficulty);
  if (!key) return false;
  const normalized = normalizeProfile(profile);
  try {
    if (normalized) globalThis.localStorage.setItem(key, JSON.stringify(normalized));
    else globalThis.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** Call on launch with global settings; the returned snapshot does not change either input. */
export function applyPlayChartProfile(settings: Readonly<PlaySettings>, profile: PlayChartProfile | null): PlaySettings {
  return { ...settings, ...normalizeProfile(profile) };
}

export type PlayRunOptions = {
  mode?: "ranked" | "practice" | "demo";
  /** Bounds in source audio seconds. Omit endSec to play through the chart tail. */
  startSec?: number;
  endSec?: number;
  playbackRate?: number;
  mods?: { allBreak?: boolean; allEx?: boolean; slideHeads?: boolean; slideTracks?: boolean };
};

export type NormalizedPlayRunOptions = Required<Omit<PlayRunOptions, "endSec" | "mods">> & {
  endSec?: number;
  mods: Required<NonNullable<PlayRunOptions["mods"]>>;
};

export const MIN_PLAYBACK_RATE = 0.25;
export const MAX_PLAYBACK_RATE = 2;

/** Treat non-default requests as unofficial even when a malformed value has to be discarded. */
export function normalizePlayRunOptions(run: PlayRunOptions = {}, duration?: number): NormalizedPlayRunOptions {
  const { startSec = 0, endSec, playbackRate = 1 } = run;
  const mods = {
    allBreak: run.mods?.allBreak === true,
    allEx: run.mods?.allEx === true,
    slideHeads: run.mods?.slideHeads !== false,
    slideTracks: run.mods?.slideTracks !== false,
  };
  const customized = startSec !== 0 || endSec !== undefined || playbackRate !== 1 ||
    mods.allBreak || mods.allEx || !mods.slideHeads || !mods.slideTracks;
  const mode = run.mode === "demo" ? "demo" : customized || (run.mode !== undefined && run.mode !== "ranked") ? "practice" : "ranked";
  const limit = duration !== undefined && Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  const start = Number.isFinite(startSec) ? Math.max(0, startSec >= limit ? limit - 0.1 : startSec) : 0;
  const end = endSec !== undefined && Number.isFinite(endSec) ? Math.min(endSec, limit) : undefined;
  return {
    mode,
    startSec: start,
    ...(end !== undefined && end > start ? { endSec: end } : {}),
    playbackRate: Number.isFinite(playbackRate) ? Math.max(MIN_PLAYBACK_RATE, Math.min(MAX_PLAYBACK_RATE, playbackRate)) : 1,
    mods,
  };
}

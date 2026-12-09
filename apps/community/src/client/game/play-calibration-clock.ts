export type PlayCalibrationClockSource = "timestamp" | "latency";

type OutputClock = Pick<AudioContext, "currentTime"> & Partial<Pick<AudioContext, "getOutputTimestamp" | "baseLatency" | "outputLatency">>;

/** Map a performance-relative input timestamp to the audio reaching the listener, not render-queue time. */
export function readPlayCalibrationOutput(
  clock: OutputClock, nowMs: number, atMs = nowMs, source?: PlayCalibrationClockSource,
): { time: number; source: PlayCalibrationClockSource } | null {
  const current = clock.currentTime;
  if (!Number.isFinite(current) || current < 0 || !Number.isFinite(nowMs) || !Number.isFinite(atMs)
    || atMs < 0 || nowMs - atMs > 200 || atMs - nowMs > 5) return null;
  if (source !== "latency") {
    try {
      const { contextTime, performanceTime } = clock.getOutputTimestamp?.() ?? {};
      if (typeof contextTime === "number" && typeof performanceTime === "number"
        && contextTime >= 0 && contextTime <= current && performanceTime > 0
        && nowMs - performanceTime <= 250 && performanceTime - nowMs <= 25
        && contextTime + (nowMs - performanceTime) / 1000 <= current + 0.02) {
        const time = Math.min(current, contextTime + (Math.min(nowMs, atMs) - performanceTime) / 1000);
        if (time >= 0) return { time, source: "timestamp" };
      }
    } catch { /* Some browsers expose the API without a usable output timestamp. */ }
  }
  if (source === "timestamp") return null;
  // Same reported-latency priority as the play clock. With neither estimate, raw render time is not a substitute.
  const latency = [clock.outputLatency, clock.baseLatency].find(value => typeof value === "number" && Number.isFinite(value) && value > 0);
  if (latency === undefined) return null;
  return { time: Math.max(0, current - latency - Math.max(0, nowMs - atMs) / 1000), source: "latency" };
}

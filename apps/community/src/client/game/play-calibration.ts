export const PLAY_CALIBRATION = {
  interval: 0.6,
  warmupBeats: 4,
  measuredBeats: 16,
  minimumSamples: 12,
  windowMs: 180,
} as const;

export type PlayCalibrationInput = "keyboard" | "pointer";
export type PlayCalibrationResult = { kind: "result"; offsetMs: number; used: number }
  | { kind: "rejected"; reason: "samples" | "unstable" };

const half = PLAY_CALIBRATION.measuredBeats / 2;

function hasCoverage(indices: readonly number[]): boolean {
  const first = indices.filter(index => index < half).length;
  return indices.length >= PLAY_CALIBRATION.minimumSamples && first >= 5 && indices.length - first >= 5;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Operates only in output-clock seconds. One edge per beat, one input method per take. */
export class PlayCalibrationTake {
  private readonly samples = new Map<number, number>();
  private input: PlayCalibrationInput | undefined;
  private lastTime = -Infinity;
  private extraPresses = 0;

  constructor(readonly startTime: number) {}

  get count(): number { return this.samples.size; }

  get endTime(): number {
    const { interval, warmupBeats, measuredBeats } = PLAY_CALIBRATION;
    return this.startTime + (warmupBeats + measuredBeats - 0.5) * interval;
  }

  tap(time: number, input: PlayCalibrationInput): boolean {
    if (!Number.isFinite(time) || time <= this.lastTime) return false;
    const { interval, warmupBeats, measuredBeats, windowMs } = PLAY_CALIBRATION;
    const beat = Math.round((time - this.startTime) / interval);
    const index = beat - warmupBeats;
    if (index < 0 || index >= measuredBeats) return false;
    this.lastTime = time;
    const delta = (time - (this.startTime + beat * interval)) * 1000;
    if (Math.abs(delta) > windowMs + 1e-9 || this.samples.has(index) || (this.input && this.input !== input)) {
      this.extraPresses++;
      return false;
    }
    this.input = input;
    this.samples.set(index, delta);
    return true;
  }

  finish(): PlayCalibrationResult {
    const samples = [...this.samples.entries()];
    if (!hasCoverage(samples.map(([index]) => index))) return { kind: "rejected", reason: "samples" };
    const center = median(samples.map(([, ms]) => ms));
    const inliers = samples.filter(([, ms]) => Math.abs(ms - center) <= 45);
    if (this.extraPresses > 4 || inliers.length < Math.ceil(samples.length * 0.8)
      || !hasCoverage(inliers.map(([index]) => index))
      || Math.abs(median(inliers.filter(([i]) => i < half).map(([, ms]) => ms))
        - median(inliers.filter(([i]) => i >= half).map(([, ms]) => ms))) > 35) {
      return { kind: "rejected", reason: "unstable" };
    }
    // The game subtracts offsetMs from its song clock, so late taps need a positive value.
    return { kind: "result", offsetMs: Math.round(median(inliers.map(([, ms]) => ms))) || 0, used: inliers.length };
  }
}

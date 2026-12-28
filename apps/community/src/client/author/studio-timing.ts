import type { Chart } from "@lxns-network/maimai-chart-engine";
import { TimingTimeline } from "@lxns-network/maimai-chart-engine/timing";
import type { StudioTrack } from "./studio-analysis";

export type Peaks = { values: Float32Array; perSecond: number };

/** Take the loudest sample across all channels, including anti-phase stereo.
 * Limit storage to 4 MiB even for a long track. Never copy full PCM channels. */
export async function audioPeaks(buffer: AudioBuffer, signal: AbortSignal): Promise<Peaks | undefined> {
  if (!buffer.length || !buffer.numberOfChannels) return;
  const stride = Math.max(1, Math.floor(buffer.sampleRate / 1000), Math.ceil(buffer.length / 1_048_576));
  const values = new Float32Array(Math.ceil(buffer.length / stride));
  let lastYield = performance.now();
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const samples = buffer.getChannelData(c);
    for (let i = 0; i < values.length; i++) {
      if (i % 1024 === 0) {
        if (performance.now() - lastYield > 6) {
          await new Promise(resolve => setTimeout(resolve, 0));
          lastYield = performance.now();
        }
        if (signal.aborted) return;
      }
      const end = Math.min(samples.length, (i + 1) * stride);
      let peak = values[i];
      for (let j = i * stride; j < end; j++) peak = Math.max(peak, Math.abs(samples[j]));
      values[i] = peak;
    }
  }
  return { values, perSecond: buffer.sampleRate / stride };
}

export function nearestCell(track: StudioTrack, seconds: number) {
  const { cells } = track;
  let lo = 0, hi = cells.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cells[mid].chartSeconds < seconds) lo = mid + 1;
    else hi = mid;
  }
  const a = cells[lo - 1], b = cells[lo];
  return !a || (b && b.chartSeconds - seconds < seconds - a.chartSeconds) ? b : a;
}

/** Return the new &first, in seconds, for a chart position aligned with a sample. */
export function alignedFirst(first: number, target: number, playhead: number) {
  return Math.round((first + playhead - target) * 1000) / 1000;
}

export function tapTempo(previous: readonly number[], now: number, rate: number) {
  const last = previous.at(-1);
  const times = (last === undefined || now - last > 2500 || now <= last)
    ? [now] : [...previous.slice(-20), now];
  // A half-speed audition doubles the time between taps in wall-clock time.
  const bpm = times.length < 2 ? null : Math.round(600_000 * (times.length - 1) / (now - times[0]) / rate) / 10;
  return { times, bpm };
}

export type TimingGuide = ReturnType<typeof timingGuide>;
export function timingGuide(chart: Chart) {
  const timeline = TimingTimeline.fromChart(chart);
  const hits = chart.notes.filter(note => !note.type.includes("hold-end") && !(note.type === "slide" && note.isHeadless)).sort((a, b) => a.timingMs - b.timingMs);
  return { timeline, hits };
}

/** Search by chart time. Do not scan the whole song on every paint. */
export function firstHit(hits: TimingGuide["hits"], ms: number) {
  let lo = 0, hi = hits.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (hits[mid].timingMs < ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

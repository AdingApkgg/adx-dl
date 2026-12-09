const SIMULTANEOUS_SEC = 1e-6;
const LOOKAHEAD_SEC = 0.25;
// SoundBank's tick lasts 0.05s; retain it long enough to cancel while sounding.
const RETAIN_AFTER_START_SEC = 0.15;

type Source = { stop(): void };

/**
 * Independent answer/guide ticks, driven by the caller's animation frames, never by hits.
 * Supply `when => bank.play('tick', when)` using the existing synthesised SoundBank.
 * Loading events leaves the track stopped; reset() arms scheduling (also after pause/seek).
 */
export class GuideTrack {
  private events: number[] = [];
  private next = 0;
  private active = false;
  private pending = new Set<{ when: number; source: Source }>();

  constructor(private readonly play: (when: number) => Source | undefined | null) {}

  /** Copy/sort events and merge simultaneous keys within 1e-6 seconds. Requires reset afterwards. */
  setEvents(times: readonly number[]): void {
    this.stop();
    this.events = [];
    for (const time of [...times].sort((a, b) => a - b)) {
      if (!this.events.length || time - this.events[this.events.length - 1]! > SIMULTANEOUS_SEC) {
        this.events.push(time);
      }
    }
  }

  /** Cancel the previous schedule and arm playback from an inclusive song-time position. */
  reset(fromSec = 0): void {
    this.stop();
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.events[mid]! < fromSec) lo = mid + 1;
      else hi = mid;
    }
    this.next = lo;
    this.active = true;
  }

  /** Cancel sounding/future ticks and stay silent until an explicit reset. Keep the event list. */
  stop(): void {
    this.active = false;
    for (const { source } of this.pending) source.stop();
    this.pending.clear();
    this.next = 0;
  }

  /**
   * All times are seconds. songTimeSec is the song position already at the speakers;
   * outputTimeSec is its matching AudioContext output timestamp, NOT context.currentTime.
   * contextNowSec is the rendering clock: never start in its past, and cover its lookahead
   * even if the physical output delay exceeds the nominal window. Call once per frame.
   */
  update(songTimeSec: number, outputTimeSec: number, contextNowSec: number): void {
    if (!this.active) return;
    for (const entry of this.pending) {
      if (entry.when + RETAIN_AFTER_START_SEC <= contextNowSec) this.pending.delete(entry);
    }
    const horizon = Math.max(outputTimeSec, contextNowSec) + LOOKAHEAD_SEC;
    while (this.next < this.events.length) {
      const when = outputTimeSec + (this.events[this.next]! - songTimeSec);
      if (when > horizon) break;
      this.next++;
      if (when < contextNowSec) continue; // Drop missed events, never emit a catch-up burst.
      const source = this.play(when);
      if (source) this.pending.add({ when, source });
    }
  }
}

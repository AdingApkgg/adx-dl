import { firstHit, type TimingGuide } from "./studio-timing";

export type CueMode = "off" | "beat" | "note";

/** Short local clicks, scheduled against the same Web Audio clock as the track. */
export class StudioCues {
  private scheduled = new Set<AudioBufferSourceNode>();
  private sounds = new Map<number, AudioBuffer>();
  private until = -Infinity;
  private guide: TimingGuide | null = null;
  mode: CueMode = "off";

  configure(mode: CueMode, guide: TimingGuide | null) {
    if (mode === this.mode && this.guide === guide) return;
    this.stop();
    this.mode = mode;
    this.guide = guide;
  }

  stop() {
    for (const source of this.scheduled) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.scheduled.clear();
    this.until = -Infinity;
  }

  schedule(context: AudioContext, position: number, speed: number, end: number) {
    if (this.mode === "off" || !this.guide) return;
    const from = Math.max(position, this.until);
    const until = Math.min(end, position + 0.12 * speed);
    if (from >= until) return;
    this.until = until;
    const { timeline, hits } = this.guide;
    const now = context.currentTime;
    const when = (time: number) => now + (time - position) / speed;
    if (this.mode === "beat") {
      const start = Math.ceil(timeline.beatFromMs(from * 1000) - 1e-7);
      for (let i = 0; i < 16; i++) {
        const time = timeline.msFromBeat(start + i) / 1000;
        if (time >= until) break;
        this.click(context, when(time), (start + i) % 4 === 0 ? 1450 : 910);
      }
    } else {
      let last = -Infinity;
      for (let i = firstHit(hits, from * 1000); i < hits.length; i++) {
        const time = hits[i].timingMs / 1000;
        if (time >= until) break;
        if (time - last < 0.008) continue;
        this.click(context, when(time), 1150);
        last = time;
      }
    }
  }

  private click(context: AudioContext, at: number, frequency: number) {
    let sound = this.sounds.get(frequency);
    if (!sound) {
      sound = context.createBuffer(1, Math.floor(context.sampleRate * 0.035), context.sampleRate);
      const data = sound.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const t = i / sound.sampleRate;
        data[i] = Math.sin(2 * Math.PI * frequency * t) * Math.exp(-155 * t) * 0.32;
      }
      this.sounds.set(frequency, sound);
    }
    const source = context.createBufferSource();
    source.buffer = sound;
    source.connect(context.destination);
    this.scheduled.add(source);
    source.onended = () => { source.disconnect(); this.scheduled.delete(source); };
    source.start(at);
  }
}

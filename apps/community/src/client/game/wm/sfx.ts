/**
 * Synthesised hit/judgement effects, plus a tick for calibration and independent guide playback.
 *
 * Every sound is synthesised here rather than shipped as a sample — maimai's own sounds are not
 * ours to distribute, and a few oscillators cost nothing. Each one is rendered offline once at
 * startup and then fired from a buffer source, so hitting a note costs a single node.
 */
export type Sfx = 'tap' | 'break' | 'hold' | 'slide' | 'touch' | 'tick';

interface Recipe {
  seconds: number;
  build(ctx: OfflineAudioContext): void;
}

function noise(ctx: OfflineAudioContext, seconds: number): AudioBufferSourceNode {
  const frames = Math.ceil(seconds * ctx.sampleRate);
  const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  return src;
}

/** Percussive envelope: instant attack, exponential tail. */
function env(ctx: OfflineAudioContext, peak: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, 0);
  g.gain.exponentialRampToValueAtTime(0.0001, decay);
  return g;
}

function tone(ctx: OfflineAudioContext, freq: number, peak: number, decay: number, type: OscillatorType = 'sine') {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = env(ctx, peak, decay);
  osc.connect(g).connect(ctx.destination);
  osc.start(0);
  osc.stop(decay);
}

const RECIPES: Record<Sfx, Recipe> = {
  /* dry, bright snap — the workhorse */
  tap: {
    seconds: 0.09,
    build(ctx) {
      const n = noise(ctx, 0.09);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.9;
      n.connect(bp).connect(env(ctx, 0.5, 0.05)).connect(ctx.destination);
      n.start(0);
      tone(ctx, 1850, 0.35, 0.055);
      tone(ctx, 3300, 0.12, 0.03);
    },
  },
  /* heavier and metallic, so a BREAK is audible in a stream of taps */
  break: {
    seconds: 0.24,
    build(ctx) {
      const n = noise(ctx, 0.12);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 0.7;
      n.connect(bp).connect(env(ctx, 0.6, 0.09)).connect(ctx.destination);
      n.start(0);
      tone(ctx, 1400, 0.4, 0.22);
      tone(ctx, 2110, 0.3, 0.2);
      tone(ctx, 3550, 0.18, 0.12);
    },
  },
  /* a tap with a little body, for a hold head */
  hold: {
    seconds: 0.12,
    build(ctx) {
      const n = noise(ctx, 0.07);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 1;
      n.connect(bp).connect(env(ctx, 0.4, 0.05)).connect(ctx.destination);
      n.start(0);
      tone(ctx, 1500, 0.3, 0.06);
      tone(ctx, 420, 0.25, 0.11);
    },
  },
  /* upward filtered whoosh when a trace completes */
  slide: {
    seconds: 0.22,
    build(ctx) {
      const n = noise(ctx, 0.2);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3;
      bp.frequency.setValueAtTime(600, 0);
      bp.frequency.exponentialRampToValueAtTime(4200, 0.18);
      /* a narrow band-pass throws most of the noise away, so it needs a lot of make-up gain */
      n.connect(bp).connect(env(ctx, 3.2, 0.19)).connect(ctx.destination);
      n.start(0);
      tone(ctx, 2400, 0.18, 0.16);
    },
  },
  /* softer and rounder than a tap so the panel reads differently from the buttons */
  touch: {
    seconds: 0.1,
    build(ctx) {
      tone(ctx, 980, 0.35, 0.08);
      tone(ctx, 1470, 0.16, 0.05);
      const n = noise(ctx, 0.04);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 1800;
      n.connect(lp).connect(env(ctx, 0.18, 0.035)).connect(ctx.destination);
      n.start(0);
    },
  },
  /* calibration/guide metronome: narrow and unambiguous */
  tick: {
    seconds: 0.05,
    build(ctx) {
      tone(ctx, 1000, 0.5, 0.035, 'square');
      tone(ctx, 2000, 0.2, 0.02);
    },
  },
};

export class SoundBank {
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private buffers = new Map<Sfx, AudioBuffer>();

  async init(ctx: AudioContext, out: AudioNode) {
    this.ctx = ctx;
    this.out = out;
    await Promise.all((Object.keys(RECIPES) as Sfx[]).map(async (name) => {
      const r = RECIPES[name];
      const off = new OfflineAudioContext(1, Math.ceil(r.seconds * ctx.sampleRate), ctx.sampleRate);
      r.build(off);
      this.buffers.set(name, await off.startRendering());
    }));
  }

  /** Fire a stoppable sound; `when` is an AudioContext timestamp, 0 meaning right now. */
  play(name: Sfx, when = 0, gain = 1): AudioBufferSourceNode | undefined {
    const ctx = this.ctx;
    const buf = this.buffers.get(name);
    if (!ctx || !buf || !this.out) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    let g: GainNode | undefined;
    if (gain === 1) {
      src.connect(this.out);
    } else {
      g = ctx.createGain();
      g.gain.value = gain;
      src.connect(g).connect(this.out);
    }
    src.onended = () => {
      src.disconnect();
      g?.disconnect();
      src.onended = null;
    };
    src.start(when || ctx.currentTime);
    return src;
  }
}

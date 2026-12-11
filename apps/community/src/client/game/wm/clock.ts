import { getAudioContextOutputTime } from '../../../../../../packages/maimai-chart-engine/src/core/audio/audioClock';

/** Scheduling lead-in before the decoded track starts. */
const START_LEAD = 0.1;
/** One deadline for fetch, body reading and decoding combined. */
const LOAD_TIMEOUT_MS = 15_000;

/** Resume and decode are not abortable in Web Audio; still settle the caller's promise promptly. */
async function abortable<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  let onAbort!: () => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    const result = await Promise.race([task, cancelled]);
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  /** Context clock anchor for the currently scheduled source. */
  private startedAt = 0;
  private fromSec = 0;
  private endSec = 0;
  private rate = 1;
  private _playing = false;
  private _lastTime = 0;
  private _endedAtOutputTime: number | null = null;
  private gain: GainNode | null = null;
  private effects: GainNode | null = null;
  private recording: MediaStreamAudioDestinationNode | null = null;
  private loadController: AbortController | null = null;
  private playController: AbortController | null = null;
  private closePromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.closePromise) throw new DOMException('Audio engine is disposed', 'InvalidStateError');
    if (this.ctx) return;
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.gain = this.ctx.createGain();
    this.gain.connect(this.ctx.destination);
  }

  private requireContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      throw new DOMException('Audio context is not available', 'InvalidStateError');
    }
    return this.ctx;
  }

  /** 0-1. Muting still keeps the clock running. */
  get volume(): number { return this.gain?.gain.value ?? 1; }
  set volume(v: number) { if (this.gain) this.gain.gain.value = Math.max(0, Math.min(1, v)); }

  /** Load a URL, local Blob or prefetched track for sample-accurate seeking. */
  async loadTrack(track: string | Blob | {
    decodeAudio(context: AudioContext, signal: AbortSignal): Promise<AudioBuffer>;
  }, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const ctx = this.requireContext();
    this.loadController?.abort(new DOMException('Superseded by a newer track', 'AbortError'));
    const controller = new AbortController();
    this.loadController = controller;
    const pending = controller.signal;
    const forwardAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', forwardAbort, { once: true });
    const timeout = setTimeout(() => {
      controller.abort(new DOMException('Audio load timed out', 'TimeoutError'));
    }, LOAD_TIMEOUT_MS);
    this.stop();
    this.buffer = null;
    this._lastTime = 0;
    this._endedAtOutputTime = null;

    const decode = async () => {
      if (typeof track !== 'string' && 'decodeAudio' in track) return track.decodeAudio(ctx, pending);
      const local = async () => {
        if (typeof track !== 'string') return track.arrayBuffer();
        const response = await fetch(track, { signal: pending });
        pending.throwIfAborted();
        if (!response.ok) throw new Error(`Audio fetch failed: ${response.status}`);
        return response.arrayBuffer();
      };
      const data = await local();
      pending.throwIfAborted();
      return ctx.decodeAudioData(data);
    };
    try {
      const buffer = await abortable(decode(), pending);
      pending.throwIfAborted();
      this.buffer = buffer;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', forwardAbort);
      if (this.loadController === controller) this.loadController = null;
    }
  }

  /** Seek by source seconds; lead is wall seconds. Call directly from a user gesture. */
  async play(fromSec = 0, leadSec = START_LEAD, playbackRate = 1, endSec?: number): Promise<void> {
    const ctx = this.requireContext();
    const buffer = this.buffer;
    if (!buffer) throw new DOMException('No decoded track is loaded', 'InvalidStateError');
    if (!Number.isFinite(leadSec) || leadSec < 0) throw new RangeError('leadSec must be finite and non-negative');
    if (!Number.isFinite(fromSec) || (endSec !== undefined && !Number.isFinite(endSec))) throw new RangeError('Track bounds must be finite');
    if (!Number.isFinite(playbackRate) || playbackRate <= 0) throw new RangeError('playbackRate must be finite and positive');
    this.stop();
    this._endedAtOutputTime = null;
    const controller = new AbortController();
    this.playController = controller;
    try {
      if (ctx.state !== 'running') await abortable(ctx.resume(), controller.signal);
      controller.signal.throwIfAborted();

      const end = Math.min(buffer.duration, Math.max(0, endSec ?? buffer.duration));
      const from = Math.min(end, Math.max(0, fromSec));
      const startAt = ctx.currentTime + leadSec;
      if (from < end) {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        if (playbackRate !== 1) source.playbackRate.value = playbackRate;
        source.connect(this.gain ?? ctx.destination);
        try {
          // Web Audio's duration argument is in source seconds, independent of playbackRate.
          if (end < buffer.duration) source.start(startAt, from, end - from);
          else source.start(startAt, from);
        } catch (error) {
          source.disconnect();
          throw error;
        }
        this.source = source;
        source.onended = () => {
          source.onended = null;
          source.disconnect();
          if (this.source === source) this.source = null;
          // The rendering clock can end before the speakers do; currentTime owns EOF.
        };
      }
      this.startedAt = startAt;
      this.fromSec = from;
      this.endSec = end;
      this.rate = playbackRate;
      this._lastTime = from - leadSec * playbackRate;
      this._playing = true;
    } finally {
      if (this.playController === controller) this.playController = null;
    }
  }

  /** Stop and freeze the clock where it is; returns that position. */
  pause(): number {
    this.stop();
    return this._lastTime;
  }

  stop(): void {
    this.playController?.abort(new DOMException('Playback cancelled', 'AbortError'));
    void this.currentTime;
    const source = this.source;
    if (source) {
      this.source = null;
      source.onended = null;
      try { source.stop(); } catch { /* already stopped */ }
      source.disconnect();
    }
    this._playing = false;
  }

  /** Abort pending operations, silence the output and permanently close this engine. */
  dispose(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.loadController?.abort(new DOMException('Audio engine disposed', 'AbortError'));
    this.stop();
    this.gain?.disconnect();
    this.gain = null;
    this.effects?.disconnect();
    this.effects = null;
    for (const track of this.recording?.stream.getTracks() ?? []) track.stop();
    this.recording = null;
    this.buffer = null;
    const ctx = this.ctx;
    this.ctx = null;
    this._endedAtOutputTime = null;
    this.closePromise = ctx && ctx.state !== 'closed' ? ctx.close() : Promise.resolve();
    return this.closePromise;
  }

  /** Song time at the speakers, including pre-roll. Freezes at the scheduled source end. */
  get currentTime(): number {
    if (this.ctx && this._playing) {
      const output = this.outputTime;
      const end = this.startedAt + (this.endSec - this.fromSec) / this.rate;
      if (output >= end) {
        this._lastTime = this.endSec;
        this._endedAtOutputTime = end;
        this._playing = false;
      } else {
        this._lastTime = this.fromSec + (output - this.startedAt) * this.rate;
      }
    }
    return this._lastTime;
  }

  get playing(): boolean {
    void this.currentTime;
    return this._playing;
  }

  /** Output-side EOF or scheduled segment end (not paused/stopped). */
  get ended(): boolean { return this.endedAtOutputTime !== null; }

  /** Output clock timestamp of the scheduled source end. Allows callers to advance a chart tail. */
  get endedAtOutputTime(): number | null {
    void this.currentTime;
    return this._endedAtOutputTime;
  }

  get duration(): number { return this.buffer?.duration ?? 0; }

  /** The context, for scheduling sound effects on the same clock. */
  get context(): AudioContext | null { return this.ctx; }

  /** Song gain. Guide/hit effects keep their existing independent volume settings. */
  get output(): AudioNode | null { return this.gain; }

  get effectsOutput(): AudioNode | null {
    const ctx = this.ctx;
    if (ctx && !this.effects) {
      this.effects = ctx.createGain();
      this.effects.connect(ctx.destination);
      if (this.recording) this.effects.connect(this.recording);
    }
    return this.effects;
  }

  /** Lazily tee the mix, without routing anything back to the speakers. */
  getRecordingAudio(): MediaStream | undefined {
    const ctx = this.ctx;
    if (!ctx || typeof ctx.createMediaStreamDestination !== 'function') return undefined;
    if (!this.recording) {
      const recording = ctx.createMediaStreamDestination();
      this.gain?.connect(recording);
      this.effects?.connect(recording);
      this.recording = recording;
    }
    return this.recording.stream;
  }

  /** Context time currently reaching the speakers; the reference gameplay is judged against. */
  get outputTime(): number { return this.ctx ? getAudioContextOutputTime(this.ctx) : 0; }

  /** Measured output latency in seconds (0 when the browser doesn't report one). */
  get outputLatency(): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    const l = ctx.outputLatency ?? ctx.baseLatency ?? 0;
    return Number.isFinite(l) && l > 0 ? l : 0;
  }
}

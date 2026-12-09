import { type PlayCalibrationClockSource, readPlayCalibrationOutput } from "./play-calibration-clock";
import { PLAY_CALIBRATION, type PlayCalibrationInput, type PlayCalibrationResult, PlayCalibrationTake } from "./play-calibration";

export type PlayCalibrationAudioEvents = {
  onReady: () => void;
  onTap: (count: number) => void;
  onFinish: (value: PlayCalibrationResult, source: PlayCalibrationClockSource) => void;
  onError: (reason: "audio" | "interrupted") => void;
};

const STARTUP_MS = 5_000;
const MAX_TAKE_MS = 20_000;

/** Call directly from a user gesture. Owns its context; never plays a chart or borrows the gameplay clock. */
export function startPlayCalibrationAudio(events: PlayCalibrationAudioEvents) {
  const listeners = new AbortController();
  const { signal } = listeners;
  const clicks: OscillatorNode[] = [];
  let context: AudioContext | undefined;
  let take: PlayCalibrationTake | undefined;
  let source: PlayCalibrationClockSource | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let lastClockAt = 0;

  function stop() {
    if (signal.aborted) return;
    listeners.abort();
    clearInterval(poll);
    clearTimeout(timeout);
    for (const click of clicks) {
      try { click.stop(); } catch { /* A setup error can leave an oscillator unstarted. */ }
      click.disconnect();
    }
    if (context && context.state !== "closed") void context.close().catch(() => {});
  }

  function fail(reason: "audio" | "interrupted") {
    if (signal.aborted) return;
    stop();
    events.onError(reason);
  }

  function interrupt() { fail("interrupted"); }
  window.addEventListener("blur", interrupt, { signal });
  window.addEventListener("pagehide", interrupt, { signal });
  document.addEventListener("visibilitychange", () => { if (document.hidden) interrupt(); }, { signal });
  timeout = setTimeout(() => fail("audio"), STARTUP_MS);

  async function start() {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    context = ctx;
    await ctx.resume();
    if (signal.aborted) return;
    if (ctx.state !== "running" || !Number.isFinite(ctx.currentTime)) throw new Error("Calibration audio did not start");
    if (document.hidden) { interrupt(); return; }
    ctx.addEventListener("statechange", () => { if (ctx.state !== "running") interrupt(); }, { signal });
    ctx.addEventListener("sinkchange", interrupt, { signal });

    const current = new PlayCalibrationTake(ctx.currentTime + 0.4);
    const { interval, warmupBeats, measuredBeats } = PLAY_CALIBRATION;
    for (let i = 0; i < warmupBeats + measuredBeats; i++) {
      const beat = current.startTime + i * interval;
      const click = ctx.createOscillator();
      clicks.push(click);
      const gain = ctx.createGain();
      click.frequency.value = i < warmupBeats ? 600 : 800;
      gain.gain.setValueAtTime(0, beat);
      gain.gain.linearRampToValueAtTime(0.13, beat + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.001, beat + 0.045);
      click.connect(gain).connect(ctx.destination);
      click.start(beat);
      click.stop(beat + 0.05);
    }
    take = current;
    clearTimeout(timeout);
    timeout = setTimeout(() => fail("audio"), MAX_TAKE_MS);
    lastClockAt = performance.now();
    poll = setInterval(() => {
      const now = performance.now();
      const output = readPlayCalibrationOutput(ctx, now, now, source);
      if (!output) {
        if (now - lastClockAt > 1_000) fail("audio");
        return;
      }
      lastClockAt = now;
      if (output.time >= current.endTime) {
        stop();
        events.onFinish(current.finish(), source ?? output.source);
      }
    }, 50);
    events.onReady();
  }

  void start().catch(() => fail("audio"));
  return {
    stop,
    tap(at: number, input: PlayCalibrationInput) {
      if (signal.aborted || !take || context?.state !== "running") return;
      const output = readPlayCalibrationOutput(context, performance.now(), at, source);
      if (output && take.tap(output.time, input)) {
        // Do not mix hardware timestamps and a latency estimate in one result.
        source = output.source;
        events.onTap(take.count);
      }
    },
  };
}

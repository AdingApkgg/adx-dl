import type { Chart, MirrorMode, Note } from "@lxns-network/maimai-chart-engine";
import type { StudioCues } from "../author/studio-cues";
import { ApiError, expectOk } from "@/shared/api-client";
import type { ChartAssetRole, ChartDifficulty, ChartImportSummary } from "@/shared/charts";
import { normalizeChartMaidata } from "@/shared/charts-maidata";
import { mediaOrigin, PREVIEW_RATES, previewAudioStart } from "./chart-preview-controls";
import { loopPosition, normalizePreviewRange, type PreviewRange } from "./chart-preview-practice";

type AssetUrl = (id: string, versionId: string, role: ChartAssetRole) => string;
export type LocalPreviewAssets = Readonly<Partial<Record<ChartAssetRole, Blob>>>;

export type PreviewPlayer = {
  play(): Promise<void>; pause(): void; seek(seconds: number): void;
  stepMeasure(direction: -1 | 0 | 1): void; stepPosition(direction: -1 | 1): void;
  position(): number; setRate(value: number): void; setVolume(value: number): void;
  setRange(range: PreviewRange | null, enabled: boolean): void; setMirror(mode: MirrorMode): void;
  exportGif(range: PreviewRange, signal: AbortSignal, progress: (value: number) => void): Promise<Blob>;
  dispose(): void;
};
type PlaybackOptions = {
  duration: number; canvas: HTMLCanvasElement; rate: number; volume: number; mirror: MirrorMode;
  onReady(ready: boolean): void; onPlaying(playing: boolean): void; onPosition(position: number): void;
  onSilent(): void; onLoopDisabled(): void; onError(error: unknown): void;
};
type Options = PlaybackOptions & {
  id: string; versionId: string; difficulty: ChartDifficulty; summary: ChartImportSummary;
  onNotes(notes: readonly Note[]): void; onCoverFailed(): void;
} & ({ localAssets: LocalPreviewAssets; assetUrl?: never } | { localAssets?: undefined; assetUrl: AssetUrl });
type StudioOptions = PlaybackOptions & {
  studio: Chart; localAssets: { audio?: Blob }; onAudioDuration(seconds: number): void;
  /** The writing desk decodes the whole track once, even before the first Play gesture. */
  waveform?: { decode(context: BaseAudioContext): Promise<AudioBuffer>; cues: StudioCues };
};
export type StudioPreviewPlayer = PreviewPlayer & {
  replaceChart(chart: Chart, duration: number): void;
};
/** One instance owns all async work. No shared clock, chart or authorization resolver. */
export function createPreviewPlayer(options: Options): PreviewPlayer;
export function createPreviewPlayer(options: StudioOptions): StudioPreviewPlayer;
export function createPreviewPlayer(options: Options | StudioOptions): StudioPreviewPlayer {
  const { canvas } = options;
  const wave = "studio" in options ? options.waveform : undefined;
  let duration = options.duration;
  const aborter = new AbortController();
  const loadAsset = async (role: ChartAssetRole, signal = aborter.signal) => {
    if (options.localAssets) {
      const local: LocalPreviewAssets = options.localAssets;
      const file = local[role];
      if (!file) throw new Error(`Missing local preview asset: ${role}`);
      return file;
    }
    return expectOk(await fetch(options.assetUrl(options.id, options.versionId, role), { signal, cache: "no-store" }));
  };
  let disposed = false, ready = false, running = false, wantsToPlay = false;
  let time = 0, anchor = 0, started = 0, generation = 0, frame = 0, lastUpdate = 0;
  let speed = options.rate, volume = options.volume, mirror = options.mirror;
  let range: PreviewRange | null = null, loop = false;
  let chart: Chart | undefined = "studio" in options ? options.studio : undefined;
  // An intro longer than the engine's lead-in still has a reachable start.
  const minimum = () => wave && options.localAssets?.audio && chart ? Math.min(0, mediaOrigin(chart)) : 0;
  const clampTime = (value: number) => Math.max(minimum(), Math.min(duration, value));
  let buildTimeline: typeof import("@lxns-network/maimai-chart-engine").TimingTimeline.fromChart | undefined;
  let renderer: import("@lxns-network/maimai-chart-engine").MainRenderer | undefined;
  let timeline: import("@lxns-network/maimai-chart-engine").TimingTimeline | undefined;
  let resize: ResizeObserver | undefined, coverUrl: string | undefined;
  let context: AudioContext | undefined, gain: GainNode | undefined, source: AudioBufferSourceNode | undefined;
  let decoded: AudioBuffer | undefined, audio: ArrayBuffer | undefined, preparing: Promise<void> | undefined;
  let exporting: AbortController | undefined;
  let sourceLoops = false;
  const clock = () => context ? context.currentTime : performance.now() / 1000;
  const current = () => {
    const raw = running ? anchor + Math.max(0, clock() - started) * speed : time;
    return loop && range ? loopPosition(raw, range) : raw;
  };
  const render = () => { if (chart && timeline) renderer?.renderFrame(chart, timeline.beatFromMs(time * 1000), 4); };
  const stopSource = () => { wave?.cues.stop(); try { source?.stop(); } catch {} source?.disconnect(); source = undefined; sourceLoops = false; };
  const closeAudio = () => { stopSource(); gain?.disconnect(); gain = undefined; void context?.close().catch(() => {}); context = undefined; decoded = undefined; };
  const pause = () => {
    ++generation; wantsToPlay = false;
    time = clampTime(current()); running = false;
    cancelAnimationFrame(frame); stopSource(); renderer?.setIsPlaying(false);
    if (!disposed) { options.onPlaying(false); options.onPosition(time); render(); }
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true; ready = false; wantsToPlay = false; running = false; ++generation;
    aborter.abort(); exporting?.abort(); cancelAnimationFrame(frame); closeAudio(); resize?.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    renderer?.setIsPlaying(false); renderer?.setBackgroundImage(null);
    renderer = undefined; chart = undefined; timeline = undefined; audio = undefined;
    if (coverUrl) URL.revokeObjectURL(coverUrl);
    coverUrl = undefined;
  };
  const startSource = () => {
    if (!decoded || !context || !gain || disposed) return;
    const { delay, offset } = previewAudioStart(time, chart!.bpm, chart!.firstMs ?? 0, speed);
    if (offset >= decoded.duration) return;
    source = context.createBufferSource(); source.buffer = decoded;
    source.playbackRate.value = speed; source.connect(gain);
    if (loop && range) {
      const mediaA = range.start - mediaOrigin(chart!);
      const mediaB = range.end - mediaOrigin(chart!);
      // Native looping has no animation-frame gap. A range containing leading/trailing
      // silence needs the chart-clock fallback, since those samples aren't in this buffer.
      sourceLoops = mediaA >= 0 && mediaB <= decoded.duration;
      if (sourceLoops) { source.loop = true; source.loopStart = mediaA; source.loopEnd = mediaB; }
    }
    source.start(context.currentTime + delay, offset);
    if (loop && range && !sourceLoops) source.stop(context.currentTime + Math.max(0, range.end - time) / speed);
  };
  const scheduleCues = () => {
    if (wave && context) wave.cues.schedule(context, time, speed, loop && range ? range.end : duration);
  };
  const tick = () => {
    if (disposed || !running) return;
    const at = clock();
    const raw = anchor + Math.max(0, at - started) * speed;
    const wrapped = loop && range && (raw >= range.end || raw < range.start);
    time = wrapped && range ? loopPosition(raw, range) : clampTime(raw);
    if (wrapped) {
      wave?.cues.stop();
      anchor = time; started = at;
      if (!sourceLoops) { stopSource(); startSource(); }
    }
    scheduleCues();
    render();
    const now = performance.now();
    if (wrapped || now - lastUpdate >= (wave ? 32 : 100) || time >= duration) { lastUpdate = now; options.onPosition(time); }
    if (time >= duration) {
      running = false; wantsToPlay = false; stopSource(); renderer?.setIsPlaying(false); options.onPlaying(false);
    } else frame = requestAnimationFrame(tick);
  };
  const prepareAudio = () => {
    if (!preparing && (audio || (wave && (options.localAssets?.audio || wave.cues.mode !== "off")))) {
      preparing = (async () => {
        context = new AudioContext(); gain = context.createGain(); gain.gain.value = volume; gain.connect(context.destination);
        if (!wave) await context.resume();
        if (disposed) return;
        const bytes = audio; audio = undefined;
        const buffer = wave && options.localAssets?.audio ? await wave.decode(context)
          : bytes ? await context.decodeAudioData(bytes) : undefined;
        if (disposed || !buffer) return;
        decoded = buffer;
        if ("studio" in options) options.onAudioDuration(buffer.duration);
      })().catch(() => { closeAudio(); audio = undefined; if (!disposed) options.onSilent(); });
    }
    return preparing ?? Promise.resolve();
  };
  const onVisibility = () => {
    // An explicit pause avoids invisible chart-clock advancement, including loops with silence.
    if (document.hidden && (loop || wave) && wantsToPlay) pause();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const player: StudioPreviewPlayer = {
    replaceChart(next, seconds) {
      if (!("studio" in options) || disposed || (chart === next && duration === seconds)) return;
      // Keep the decoded track, renderer and playhead across edits. Only reschedule
      // audio when the media offset or active playback window actually changes.
      const resync = chart?.bpm !== next.bpm || chart?.firstMs !== next.firstMs ||
        player.position() >= seconds || Boolean(loop && range && range.end > seconds);
      const shift = wave && options.localAssets?.audio && chart ? mediaOrigin(next) - mediaOrigin(chart) : 0;
      const resume = wantsToPlay;
      if (resync) pause();
      duration = seconds;
      chart = next;
      timeline = buildTimeline?.(chart);
      if (range && range.end > duration) range = normalizePreviewRange(range, duration);
      if (resync) {
        // Keep the sample under the playhead fixed while &first / BPM moves the notes.
        time = clampTime(time + shift);
        if (loop && range && (time < range.start || time >= range.end)) time = range.start;
        options.onPosition(time);
      }
      render();
      if (resync && resume && time < duration) void player.play();
    },
    async play() {
      if (disposed || !ready || running || exporting) return;
      wantsToPlay = true; options.onPlaying(true);
      const attempt = ++generation;
      if (loop && range && (time < range.start || time >= range.end)) time = range.start;
      else if (time >= duration) time = minimum();
      const prepared = prepareAudio();
      // Unlock iOS audio in the user's gesture, before awaiting the decoder.
      if (wave && context?.state === "suspended") void context.resume().catch(() => {});
      await prepared;
      if (disposed || attempt !== generation || !wantsToPlay) return;
      if (context) {
        try { await context.resume(); }
        catch { closeAudio(); if (!disposed) options.onSilent(); }
      }
      if (disposed || attempt !== generation || !wantsToPlay) return;
      anchor = time; started = clock(); running = true;
      renderer?.setIsPlaying(true); startSource(); scheduleCues(); options.onPlaying(true); frame = requestAnimationFrame(tick);
    },
    pause,
    position: () => clampTime(current()),
    seek(seconds) {
      if (disposed || exporting || !Number.isFinite(seconds)) return;
      const resume = wantsToPlay; pause(); time = clampTime(seconds);
      if (loop && range && (time < range.start || time >= range.end)) { loop = false; options.onLoopDisabled(); }
      render(); options.onPosition(time);
      if (resume && time < duration) void player.play();
    },
    stepMeasure(direction) {
      if (!ready || !timeline) return;
      const beatsPerMeasure = 4;
      const beat = timeline.beatFromMs(player.position() * 1000);
      const measure = Math.floor((beat + 1e-7) / beatsPerMeasure) + direction;
      player.seek(timeline.msFromBeat(Math.max(0, measure) * beatsPerMeasure) / 1000);
    },
    stepPosition(direction) {
      const timing = timeline;
      if (!ready || !timing) return;
      const beatsPerMeasure = 4;
      const beat = timing.beatFromMs(player.position() * 1000);
      const step = (at: number) => beatsPerMeasure / Math.min(32, Math.max(1, timing.divisorAtBeat(at)));
      const size = step(direction < 0 ? Math.max(0, beat - step(beat)) : beat);
      player.seek(timing.msFromBeat(Math.max(0, beat + direction * size)) / 1000);
    },
    setRate(value) {
      if (disposed || exporting || !PREVIEW_RATES.some(rate => rate === value)) return;
      const resume = wantsToPlay; pause(); speed = value;
      if (resume) void player.play();
    },
    setVolume(value) { volume = Math.max(0, Math.min(1, value)); if (gain) gain.gain.value = volume; },
    setRange(value, enabled) {
      if (disposed || exporting) return;
      const resume = wantsToPlay; pause();
      range = value ? normalizePreviewRange(value, duration) : null; loop = Boolean(enabled && range);
      if (loop && range && (time < range.start || time >= range.end)) time = range.start;
      options.onPosition(time); render();
      if (resume) void player.play();
    },
    setMirror(value) { mirror = value; if (!disposed) { renderer?.setMirrorMode(mirror); render(); } },
    async exportGif(selection, signal, progress) {
      if ("studio" in options || options.localAssets || disposed || !ready || !chart || exporting || signal.aborted) throw new DOMException("Export unavailable", "AbortError");
      pause();
      const job = new AbortController(); exporting = job;
      const cancel = () => job.abort(); signal.addEventListener("abort", cancel, { once: true });
      try {
        // A fresh read reauthorizes this exact version, using only its original resolver.
        const bytes = await (await loadAsset("maidata", job.signal)).arrayBuffer();
        if (job.signal.aborted || disposed) throw new DOMException("Export cancelled", "AbortError");
        const engine = await import("@lxns-network/maimai-chart-engine");
        const currentChart = engine.parseSimaiChart(normalizeChartMaidata(new TextDecoder("utf-8", { fatal: true }).decode(bytes)).text, options.difficulty, { maxNotes: 100000, maxDurationMs: 3600000 });
        const { exportPreviewGif } = await import("./export-preview-gif");
        return await exportPreviewGif({ chart: currentChart, duration, range: selection, mirror, signal: job.signal, onProgress: progress });
      } catch (failure) {
        if (!disposed && failure instanceof ApiError && failure.status < 500) {
          options.onReady(false); options.onError(failure); dispose();
        }
        throw failure;
      } finally {
        signal.removeEventListener("abort", cancel);
        if (exporting === job) exporting = undefined;
      }
    },
    dispose,
  };
  void (async () => {
    const [engine, maidata] = await Promise.all([
      import("@lxns-network/maimai-chart-engine"),
      "studio" in options ? null : loadAsset("maidata").then(asset => asset.arrayBuffer()),
    ]);
    if (disposed) return;
    if (!("studio" in options)) {
      chart = engine.parseSimaiChart(normalizeChartMaidata(new TextDecoder("utf-8", { fatal: true }).decode(maidata!)).text, options.difficulty, { maxNotes: 100000, maxDurationMs: 3600000 });
    }
    if (!chart) return;
    buildTimeline = engine.TimingTimeline.fromChart;
    timeline = buildTimeline(chart);
    renderer = new engine.MainRenderer(canvas, { sensorImagePath: "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=", showStatistics: false });
    renderer.setJudgmentLineDesign("simple"); renderer.setMirrorMode(mirror); render();
    if (!("studio" in options)) options.onNotes(chart.notes);
    resize = new ResizeObserver(() => { renderer?.resize(); render(); }); resize.observe(canvas.parentElement!);
    async function loadCover() {
      try {
        const cover = await loadAsset("cover");
        const blob = "blob" in cover ? await cover.blob() : cover;
        if (disposed) return;
        coverUrl = URL.createObjectURL(blob);
        const image = new Image(); image.src = coverUrl;
        await image.decode();
        if (disposed) return;
        renderer?.setBackgroundImage(image);
        render();
      } catch (failure) {
        if (disposed) return;
        if (failure instanceof ApiError && failure.status < 500) throw failure;
        if (coverUrl) { URL.revokeObjectURL(coverUrl); coverUrl = undefined; }
        if (!("studio" in options)) options.onCoverFailed();
      }
    }
    async function loadAudio() {
      try {
        if (wave) { void prepareAudio(); return; }
        const bytes = await (await loadAsset("audio")).arrayBuffer();
        if (disposed) return;
        audio = bytes;
      } catch (failure) {
        if (disposed) return;
        if (failure instanceof ApiError && failure.status < 500) throw failure;
        options.onSilent();
      }
    }
    await Promise.all([
      !("studio" in options) && options.summary.hasCover ? loadCover() : null,
      ("studio" in options ? options.localAssets.audio : options.summary.audio) ? loadAudio() : null,
    ]);
    if (disposed) return;
    if (wave && options.localAssets?.audio) {
      // The chart may have changed while loading the renderer. Resolve
      // sample zero using the current map, independent of render timing.
      time = clampTime(mediaOrigin(chart));
      render(); options.onPosition(time);
    }
    ready = true; options.onReady(true);
  })().catch(failure => {
    if (!disposed) { options.onReady(false); options.onError(failure); dispose(); }
  });
  return player;
}

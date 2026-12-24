import { BASE_APPROACH_TIME_MS, HI_SPEED_CONVERSION_FACTOR, MainRenderer, type Note } from "@lxns-network/maimai-chart-engine";
import type { ChartDifficulty } from "@/shared/charts";
import { CURRENT_PLAY_SCORE_RULE } from "@/shared/play-scores";
import { publicChartAssetUrl } from "../queries/public-charts";
import { toPlayNoteAppearance, type PlayAppearance } from "./play-appearance-storage";
import { type CabinetFlash, drawCabinetLights } from "./play-cabinet";
import type { PlayControlsOptions } from "./play-controls";
import { type PublicPlayLoad, startPublicPlayLoad } from "./play-public-load";
import { applyPlayRun, canFinishRun, preparePlayChart, runLeadIn, visualTime } from "./play-run";
import { normalizePlayRunOptions, type PlayRunOptions } from "./play-run-options";
import type { PlayRecord, PlaySettings } from "./play-storage";
import { type Area, areaCenter, padOf } from "./wm/areas";
import { AudioEngine } from "./wm/clock";
import { GuideTrack } from "./wm/guide";
import { InputManager } from "./wm/input";
import type { Playable } from "./wm/play";
import { JudgeSession } from "./wm/session";
import { buttonPos } from "./wm/slide";
import { SoundBank } from "./wm/sfx";
import type { TimingHistogram, TimingSummary } from "./wm/timing-stats";
import type { Judgment } from "./wm/types";

export type PlayIdentity = { chartId: string; versionId: string; difficulty: ChartDifficulty; title: string };
export type PlayLive = { combo: number; achievement: number; progress: number; countdown: number };
export type PlayResult = { record: PlayRecord; timing: TimingSummary; histogram: TimingHistogram; interrupted: boolean };
export type Player = { ready: Promise<void>; start(): Promise<void>; pause(): void; resume(): Promise<void>; dispose(): void; getRecordingAudio?(): MediaStream | undefined };

export type PlayPanel = {
  /** Logical sensor edges (including one merged C), stamped with performance.now() on receipt. */
  subscribeSensor(listener: (area: Area, down: boolean, at: number) => void): () => void;
  getSnapshot(): { status: "off" | "connecting" | "on" | "error"; held: readonly Area[] };
  subscribe(listener: () => void): () => void;
};

type Options = {
  canvas: HTMLCanvasElement;
  identity: PlayIdentity;
  settings: PlaySettings;
  hasCover: boolean;
  panel?: PlayPanel;
  panelButtons?: boolean;
  run?: PlayRunOptions;
  assets?: { maidata: Blob; audio: Blob; cover?: string; video?: string };
  publicLoad?: PublicPlayLoad;
  videoSrc?: string;
  inputOptions?: PlayControlsOptions;
  appearance?: PlayAppearance;
  cabinetLights?: boolean;
  onLive(value: PlayLive): void;
  onPause(): void;
  onFinish(result: PlayResult): void;
  onError(): void;
};

const KEYS = ["tap", "hold", "slide-head"] as const;
const NO_SENSOR = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
const JUDGMENT_LABELS: Record<Judgment, string> = { critical: "Critical", perfect: "Perfect", great: "Great", good: "Good", miss: "Miss" };
const JUDGMENT_COLORS: Record<Judgment, string> = { critical: "#f4f789", perfect: "#fbc370", great: "#f7a6e0", good: "#a7f3d0", miss: "#fda4af" };

export function createWmPlayer(options: Options): Player {
  const { canvas, identity, settings, panel, assets } = options;
  const aborter = new AbortController();
  const { signal } = aborter;
  const audio = new AudioEngine();
  const input = new InputManager();
  input.setControls(options.inputOptions);
  input.panelButtons = options.panelButtons ?? true;
  const blockedPanel = new Set<Area>();
  const bank = new SoundBank();
  const guide = new GuideTrack(when => bank.play("tick", when, settings.guideVolume / 100));
  const renderer = new MainRenderer(canvas, { sensorImagePath: NO_SENSOR, showStatistics: false });
  const consumed = new WeakSet<Note>();
  const headConsumed = new WeakSet<Note>();
  const trackCount = new WeakMap<Note, number>();
  const flashes: { note: Playable; name: string; color: string; until: number }[] = [];
  const cabinetFlashes = new Map<number, CabinetFlash>();
  const reduceMotion = options.cabinetLights ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  let chart: ReturnType<typeof preparePlayChart> | undefined;
  let run = normalizePlayRunOptions(options.run);
  const songEnd = () => run.endSec ?? audio.duration;
  let judge: JudgeSession | undefined;
  let stage: "loading" | "ready" | "starting" | "playing" | "paused" | "done" = "loading";
  let raf = 0;
  let pausedAt = 0;
  let tailOffset = 0;
  let resumed = false;
  let inputActive = false;
  let previousTime: number | undefined;
  let settledAt: number | undefined;
  let lastHud = -Infinity;

  const url = (role: "audio" | "maidata" | "cover") => publicChartAssetUrl(identity.chartId, identity.versionId, role);
  const layout = () => {
    const { centerX: cx, centerY: cy, radius } = renderer.getRenderContext();
    return { cx, cy, radius };
  };
  renderer.setGameVisibility({ consumed: note => consumed.has(note), headConsumed: note => headConsumed.has(note) });
  renderer.setHiSpeed(settings.speed);
  renderer.setJudgmentLineDesign(settings.line);
  renderer.setShowHitEffect(false); // Preview hit effects autoplay, unlike real judgment feedback.
  renderer.setShowFireworks(false);
  renderer.setBackgroundBrightness(settings.brightness / 100);
  if (options.appearance) renderer.setNoteAppearance(toPlayNoteAppearance(options.appearance));

  function draw(raw: number, now = performance.now()) {
    if (!chart) { renderer.renderEmptyStage(); return; }
    renderer.renderFrame(chart.chart, chart.timeline.beatFromMs(chart.timing.toMs(visualTime(raw, settings, run.playbackRate))), 4);
    const { ctx, radius, centerX, centerY } = renderer.getRenderContext();
    if (reduceMotion) drawCabinetLights(ctx, { cx: centerX, cy: centerY, radius }, lane => input.isHeld(lane), cabinetFlashes, now, reduceMotion.matches);
    if (!flashes.length) return;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.max(9, radius * 0.078)}px system-ui`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#10121b";
    for (const flash of flashes) {
      const point = flash.note.area ? areaCenter(flash.note.area, layout()) : buttonPos(flash.note.button, layout());
      const x = centerX + (point.x - centerX) * 0.73;
      const y = centerY + (point.y - centerY) * 0.73;
      ctx.globalAlpha = Math.max(0, Math.min(1, (flash.until - now) / 180));
      ctx.fillStyle = flash.color;
      ctx.strokeText(flash.name, x, y);
      ctx.fillText(flash.name, x, y);
    }
    ctx.restore();
  }

  const resize = new ResizeObserver(() => {
    renderer.resize();
    if (stage !== "playing") draw(pausedAt);
  });
  resize.observe(canvas.parentElement ?? canvas);
  input.init(canvas, layout, { signal, active: () => inputActive });

  function resetInput() {
    inputActive = false;
    input.clear();
    // A new player/round may attach after the down edge has already happened.
    for (const area of panel?.getSnapshot().held ?? []) blockedPanel.add(padOf(area));
  }

  if (panel) {
    let status = panel.getSnapshot().status;
    resetInput();
    const unsubscribeSensor = panel.subscribeSensor((area, down, at) => {
      if (signal.aborted) return;
      const pad = padOf(area);
      if (!down) {
        blockedPanel.delete(pad);
        input.panelUp(pad);
      } else if (status === "on") {
        if (!inputActive) blockedPanel.add(pad);
        else if (!blockedPanel.has(pad)) input.panelDown(pad, at);
      }
    });
    const unsubscribe = panel.subscribe(() => {
      if (signal.aborted) return;
      const previous = status;
      status = panel.getSnapshot().status;
      if (previous === "on" && status !== "on") {
        pause(); // Inactive stages already have no live gameplay holds or queued presses.
        blockedPanel.clear();
      }
    });
    signal.addEventListener("abort", () => {
      unsubscribeSensor();
      unsubscribe();
      blockedPanel.clear();
    }, { once: true });
  }

  const publicLoad = assets ? undefined : options.publicLoad ?? startPublicPlayLoad(identity);
  const ready = (async () => {
    publicLoad?.signal.throwIfAborted();
    await audio.init();
    signal.throwIfAborted();
    publicLoad?.signal.throwIfAborted();
    audio.volume = settings.volume / 100;
    const context = audio.context;
    const preload = (async () => {
      const maidata = assets?.maidata;
      if (maidata && maidata.size > 1_048_576) throw new Error("Maidata exceeds asset budget");
      const bytes = await (maidata?.arrayBuffer() ?? publicLoad!.maidata);
      signal.throwIfAborted();
      return preparePlayChart(new TextDecoder("utf-8", { fatal: true }).decode(bytes), identity.difficulty);
    })();
    const track = publicLoad
      ? audio.loadTrack(publicLoad, AbortSignal.any([signal, publicLoad.audioSignal]))
      : audio.loadTrack(assets!.audio, signal);
    const effectsOutput = (settings.hitVolume || settings.guideVolume) ? audio.effectsOutput : null;
    const effects = context && effectsOutput
      ? bank.init(context, effectsOutput).catch(() => { /* Unsupported effects do not block the song. */ })
      : Promise.resolve();
    const [source] = await Promise.all([preload, track, effects]);
    signal.throwIfAborted();
    publicLoad?.signal.throwIfAborted();
    // Allow a short chart tail after the audio, but reject unrelated/truncated tracks.
    if (audio.duration <= 0 || source.lastNoteEnd - audio.duration > 15) throw new Error("Audio does not cover the chart");
    run = normalizePlayRunOptions(options.run, audio.duration);
    if (assets && run.mode === "ranked") run.mode = "practice";
    chart = applyPlayRun(source, run);
    renderer.setPlaybackSpeed(run.playbackRate);
    if (settings.guideVolume) guide.setEvents(chart.notes.filter(note => note.kind !== "slide").map(note => note.time / run.playbackRate));
    for (const note of chart.notes) if (note.kind === "slide") trackCount.set(note.src, (trackCount.get(note.src) ?? 0) + 1);
    pausedAt = runLeadIn(chart.notes[0]?.time ?? run.startSec, settings, run.playbackRate, run.startSec);
    stage = "ready";
    syncVideo(pausedAt, false);
    draw(pausedAt);
  })().catch(error => {
    publicLoad?.abort(error);
    dispose();
    throw error;
  });

  const coverSrc = assets ? assets.cover : options.hasCover ? url("cover") : undefined;
  if (coverSrc && settings.brightness > 0) {
    const cover = new Image();
    cover.onload = () => {
      if (signal.aborted) return;
      renderer.setBackgroundImage(cover);
      if (stage !== "playing") draw(pausedAt);
    };
    cover.src = coverSrc;
    signal.addEventListener("abort", () => { cover.onload = null; cover.removeAttribute("src"); }, { once: true });
  }

  const videoSrc = options.videoSrc ?? assets?.video;
  const video = videoSrc && settings.brightness > 0 ? document.createElement("video") : undefined;
  let videoPlayPending = false;
  let videoFailed = false;
  const disableVideo = () => {
    videoFailed = true;
    video?.pause();
    renderer.setBackgroundVideo(null);
  };
  if (video && videoSrc) {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.addEventListener("loadeddata", () => {
      if (stage === "playing") return;
      syncVideo(pausedAt, false);
      draw(pausedAt);
    }, { signal });
    video.addEventListener("seeked", () => { if (stage !== "playing") draw(pausedAt); }, { signal });
    video.addEventListener("error", disableVideo, { signal });
    video.src = videoSrc;
    renderer.setBackgroundVideo(video);
    signal.addEventListener("abort", () => {
      renderer.setBackgroundVideo(null);
      video.pause();
      video.removeAttribute("src");
      video.load();
      // The caller owns the selected URL, including its lifetime across restarts.
    }, { once: true });
  }

  function syncVideo(raw: number, playing: boolean) {
    if (!video || videoFailed || video.readyState < 1) return;
    try {
      const end = Math.min(songEnd(), Number.isFinite(video.duration) ? video.duration : Infinity);
      const time = Math.max(0, Math.min(raw, end));
      const play = playing && time < end;
      if (!play && !video.paused) video.pause();
      // Ignore normal decode/run-ahead drift; never seek the decoder each animation frame.
      if (!video.seeking && Math.abs(video.currentTime - time) > (play ? 0.25 : 0.04)) video.currentTime = time;
      if (play && video.paused && !videoPlayPending) {
        video.playbackRate = run.playbackRate;
        videoPlayPending = true;
        void video.play().catch(() => {
          if (!signal.aborted && stage === "playing") disableVideo();
        }).finally(() => { videoPlayPending = false; });
      }
    } catch { disableVideo(); } // Optional media never blocks gameplay.
  }

  function rawTime() {
    const time = audio.currentTime;
    const end = audio.endedAtOutputTime;
    return time + tailOffset + (end === null ? 0 : Math.max(0, audio.outputTime - end) * run.playbackRate);
  }

  function finish(session: JudgeSession) {
    stage = "done";
    audio.stop();
    guide.stop();
    syncVideo(songEnd(), false);
    renderer.setIsPlaying(false);
    resetInput();
    const timing = session.timing.summary(KEYS);
    options.onFinish({
      record: { ...identity, ruleVersion: CURRENT_PLAY_SCORE_RULE, id: crypto.randomUUID(), at: Date.now(), achievement: session.achievement(), clear: session.clearType(), combo: session.bestCombo, notes: session.noteCount, dxScore: session.dxScore, dxMax: session.dxMax, counts: { ...session.counts }, early: timing.fast, late: timing.late, averageMs: timing.avgMs },
      timing,
      histogram: session.timing.histogram(KEYS),
      // Existing persistence/reporting and scoreboards all gate on `interrupted`.
      interrupted: resumed || run.mode !== "ranked",
    });
  }

  function frame(now: number) {
    if (!judge || !chart || stage !== "playing") return;
    try {
      const raw = rawTime();
      const rate = run.playbackRate;
      const boundaryReached = run.endSec !== undefined && raw >= run.endSec;
      const time = visualTime(Math.min(raw, run.endSec ?? Infinity), settings, rate);
      const canJudge = !resumed || raw >= pausedAt;
      const countdown = Math.ceil(Math.max(0, ((resumed ? pausedAt : run.startSec) - raw) / rate));
      if (canJudge) {
        if (run.mode === "demo") {
          judge.advanceDemo(boundaryReached ? Math.max(time, run.endSec ?? time) : time);
        } else {
          inputActive = !boundaryReached;
          if (inputActive) input.pollGamepads(now);
          const delta = previousTime === undefined ? 0 : Math.max(0, Math.min(0.1 * rate, time - previousTime));
          previousTime = time;
          const judgePress = (at: number) => raw - Math.max(0, now - at) / 1000 * rate;
          for (const press of input.flushButtons()) {
            const at = judgePress(press.at);
            if (at <= (run.endSec ?? Infinity)) judge.pressButton(press.value, visualTime(at, settings, rate));
          }
          for (const press of input.flushAreas()) {
            const at = judgePress(press.at);
            if (at <= (run.endSec ?? Infinity)) judge.pressArea(press.value, visualTime(at, settings, rate));
          }
          judge.advance(time, delta);
        }
        if (boundaryReached) judge.finishSegment();
      }
      const context = audio.context;
      if (!boundaryReached && settings.guideVolume && context) guide.update(time / rate, audio.outputTime, context.currentTime);
      syncVideo(canJudge ? raw : pausedAt, canJudge && raw >= run.startSec && raw < songEnd());
      while (flashes[0] && flashes[0].until <= now) flashes.shift();
      draw(canJudge ? Math.min(raw, run.endSec ?? Infinity) : pausedAt, now);
      if (now - lastHud >= 65) {
        lastHud = now;
        options.onLive({ combo: judge.currentCombo, achievement: judge.achievement(), progress: Math.max(0, Math.min(1, (raw - run.startSec) / (songEnd() - run.startSec))), countdown });
      }
      if (judge.settled && judge.noteCount === Object.values(judge.counts).reduce((sum, count) => sum + count, 0)) {
        settledAt ??= raw;
        if (boundaryReached || canFinishRun(raw / rate, songEnd() / rate, settledAt / rate)) { finish(judge); return; }
      }
      raf = requestAnimationFrame(frame);
    } catch {
      dispose();
      options.onError();
    }
  }

  async function begin(resume: boolean) {
    if (signal.aborted || stage !== (resume ? "paused" : "ready") || !chart) return;
    stage = "starting";
    if (!resume) {
      judge = new JudgeSession(chart.notes, { input, layout, useEx: run.mods.allEx, playbackRate: run.playbackRate, hooks: {
        onConsume(note, headOnly) {
          if (headOnly) {
            headConsumed.add(note.src);
            if (!trackCount.has(note.src)) consumed.add(note.src);
          } else if (note.kind === "slide") {
            const remaining = (trackCount.get(note.src) ?? 1) - 1;
            trackCount.set(note.src, remaining);
            if (!remaining) consumed.add(note.src);
          } else consumed.add(note.src);
        },
        onSound(sound) { if (settings.hitVolume) bank.play(sound, 0, settings.hitVolume / 100); },
        onJudgment(note, grade, early) {
          if (reduceMotion && note.button >= 1 && note.button <= 8 && grade !== "miss") {
            cabinetFlashes.set(note.button, { color: JUDGMENT_COLORS[grade], until: performance.now() + 130 });
          }
          if (!settings.feedback) return;
          flashes.push({ note, name: `${JUDGMENT_LABELS[grade]}${grade === "miss" || grade === "critical" ? "" : early ? " Fast" : " Late"}`, color: JUDGMENT_COLORS[grade], until: performance.now() + 330 });
          if (flashes.length > 16) flashes.shift();
        },
      } }, BASE_APPROACH_TIME_MS / (settings.speed * HI_SPEED_CONVERSION_FACTOR) / 1000);
      judge.lateSec = run.mode === "demo" ? 0 : settings.judgeB / 60 * run.playbackRate;
    }
    const from = Math.min(songEnd(), Math.max(run.startSec, pausedAt));
    tailOffset = Math.max(0, pausedAt - from);
    const lead = Math.max(0, from - pausedAt) / run.playbackRate + (resume ? 1.1 : 0);
    await audio.play(from, lead, run.playbackRate, run.endSec);
    if (signal.aborted) return;
    resetInput();
    previousTime = undefined;
    lastHud = -Infinity;
    renderer.setIsPlaying(true);
    stage = "playing";
    guide.reset(visualTime(pausedAt, settings, run.playbackRate) / run.playbackRate);
    if (document.hidden || !document.hasFocus()) pause();
    else raf = requestAnimationFrame(frame);
  }

  function pause() {
    if (stage !== "playing") return;
    const raw = Math.min(rawTime(), run.endSec ?? Infinity);
    pausedAt = resumed ? Math.max(pausedAt, raw) : raw;
    if (settledAt !== undefined) settledAt = pausedAt;
    resumed = true;
    stage = "paused";
    resetInput();
    flashes.length = 0;
    cabinetFlashes.clear();
    guide.stop();
    audio.pause();
    syncVideo(pausedAt, false);
    renderer.setIsPlaying(false);
    cancelAnimationFrame(raf);
    draw(pausedAt);
    options.onPause();
  }

  function dispose() {
    if (signal.aborted) return;
    inputActive = false;
    aborter.abort();
    publicLoad?.abort();
    guide.stop();
    cancelAnimationFrame(raf);
    resize.disconnect();
    void audio.dispose().catch(() => { /* Already closing. */ });
  }

  window.addEventListener("blur", pause, { signal });
  window.addEventListener("pagehide", dispose, { signal });
  window.addEventListener("keydown", event => {
    if (event.code === "Escape" && stage === "playing") { event.preventDefault(); pause(); }
  }, { signal });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); }, { signal });
  return { ready, start: () => begin(false), pause, resume: () => begin(true), dispose, getRecordingAudio: () => audio.getRecordingAudio() };
}

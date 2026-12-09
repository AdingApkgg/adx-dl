export type PlayRecordingAudio = AudioNode | MediaStream | null;
export type PlayRecordingState =
  | { status: "idle" }
  | { status: "recording"; audio: boolean }
  | { status: "stopping" }
  | { status: "ready"; blob: Blob; audio: boolean; limit: boolean }
  | { status: "error"; reason: "unsupported" | "failed" | "size" | "empty" };

type RecordingResult = Exclude<PlayRecordingState, { status: "idle" | "recording" }>;
type BrowserWindow = Window & typeof globalThis;

export const PLAY_RECORDING_LIMIT_MINUTES = 8;
const MAX_DURATION_MS = PLAY_RECORDING_LIMIT_MINUTES * 60_000;
const MAX_BYTES = 128 * 1024 * 1024;
const SOFT_MAX_BYTES = MAX_BYTES - 8 * 1024 * 1024;
const MAX_EDGE = 1280;
const FPS = 30;
const CHUNK_INTERVAL_MS = 1_000;
const STOP_TIMEOUT_MS = 5_000;

export class PlayMediaError extends Error {
  constructor(public readonly reason: "unsupported" | "failed" | "popup") { super(reason); }
}

export function supportsPlayRecording(host: BrowserWindow): boolean {
  return typeof host.MediaRecorder === "function" && typeof host.MediaStream === "function" &&
    typeof host.HTMLCanvasElement?.prototype.captureStream === "function";
}

function dimensions({ width, height }: HTMLCanvasElement): [number, number] {
  const ratio = Math.min(1, MAX_EDGE / Math.max(width, height));
  // Use even dimensions for codecs which require 4:2:0 chroma subsampling.
  return [Math.max(2, Math.floor(width * ratio / 2) * 2), Math.max(2, Math.floor(height * ratio / 2) * 2)];
}

function copyFrame(ctx: CanvasRenderingContext2D, target: HTMLCanvasElement, canvas: HTMLCanvasElement) {
  const ratio = Math.min(target.width / canvas.width, target.height / canvas.height);
  const width = canvas.width * ratio;
  const height = canvas.height * ratio;
  if (width !== target.width || height !== target.height) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, target.width, target.height);
  }
  ctx.drawImage(canvas, (target.width - width) / 2, (target.height - height) / 2, width, height);
}

function hasRecordingDestination(context: BaseAudioContext): context is AudioContext {
  return "createMediaStreamDestination" in context && typeof context.createMediaStreamDestination === "function";
}

function mimeTypes(audio: boolean): string[] {
  return audio
    ? ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
    : ["video/webm;codecs=vp8", "video/webm", "video/mp4"];
}

/** Call in the click handler. Only the private canvas and an optional game mix are recorded. */
export function startPlayRecording({ host, canvas, audio, onState }: {
  host: BrowserWindow;
  canvas: HTMLCanvasElement;
  audio: PlayRecordingAudio;
  onState(state: RecordingResult): void;
}): { audio: boolean; stop(): void; dispose(): void } {
  const target = host.document.createElement("canvas");
  if (typeof host.MediaRecorder !== "function" || typeof host.MediaStream !== "function" ||
      typeof target.captureStream !== "function") throw new PlayMediaError("unsupported");
  if (!canvas.width || !canvas.height) throw new PlayMediaError("failed");
  [target.width, target.height] = dimensions(canvas);
  const ctx = target.getContext("2d", { alpha: false });
  if (!ctx) throw new PlayMediaError("unsupported");
  copyFrame(ctx, target, canvas);

  const tracks: MediaStreamTrack[] = [];
  let detachAudio: (() => void) | undefined;
  let frame = 0;
  let deadline = 0;
  let stopTimeout = 0;
  let recorder: MediaRecorder | undefined;
  let bytes = 0;
  let chunks: Blob[] = [];
  let lastFrame = -Infinity;
  let closed = false;
  let stopping = false;
  let limited = false;
  let hasAudio = false;
  const startedAt = host.performance.now();
  function cleanup() {
    host.cancelAnimationFrame(frame);
    host.clearTimeout(deadline);
    host.clearTimeout(stopTimeout);
    recorder?.removeEventListener("dataavailable", data);
    recorder?.removeEventListener("stop", finished);
    recorder?.removeEventListener("error", failed);
    if (recorder && recorder.state !== "inactive") {
      try { recorder.stop(); } catch { /* The encoder may already have stopped. */ }
    }
    try { detachAudio?.(); } catch { /* The player may have torn down its graph first. */ }
    for (const track of tracks) track.stop();
    chunks = [];
    target.width = target.height = 0;
  }
  function complete(state?: RecordingResult) {
    if (closed) return;
    closed = true;
    cleanup();
    if (state) onState(state);
  }
  function failed() { complete({ status: "error", reason: "failed" }); }
  function finished() {
    if (!bytes) { complete({ status: "error", reason: "empty" }); return; }
    const type = recorder?.mimeType || chunks.find(chunk => chunk.type)?.type;
    if (!type || !/^video\/(?:webm|mp4|x-matroska)(?:;|$)/i.test(type)) { failed(); return; }
    complete({ status: "ready", blob: new Blob(chunks, { type }), audio: hasAudio, limit: limited });
  }
  function stop() {
    if (closed || stopping) return;
    stopping = true;
    host.cancelAnimationFrame(frame);
    host.clearTimeout(deadline);
    onState({ status: "stopping" });
    stopTimeout = host.setTimeout(failed, STOP_TIMEOUT_MS);
    if (recorder?.state !== "inactive") {
      try { recorder?.stop(); } catch { failed(); }
    }
  }
  function stopAtLimit() { limited = true; stop(); }
  function data({ data: chunk }: BlobEvent) {
    if (closed || !chunk.size) return;
    if (chunk.size > MAX_BYTES - bytes) {
      // Missing container chunks can make the result unreadable. Reject the whole clip.
      complete({ status: "error", reason: "size" });
      return;
    }
    bytes += chunk.size;
    chunks.push(chunk);
    if (!stopping && (bytes >= SOFT_MAX_BYTES || host.performance.now() - startedAt >= MAX_DURATION_MS)) stopAtLimit();
  }
  function draw(now: number) {
    if (closed || stopping) return;
    if (now - startedAt >= MAX_DURATION_MS) { stopAtLimit(); return; }
    if (now - lastFrame >= 1000 / FPS - 1 && canvas.width && canvas.height) {
      try { copyFrame(ctx!, target, canvas); } catch { failed(); return; }
      lastFrame = now;
    }
    frame = host.requestAnimationFrame(draw);
  }

  try {
    const video = target.captureStream(FPS);
    tracks.push(...video.getVideoTracks());
    if (!tracks.length) throw new PlayMediaError("unsupported");
    if (audio && "getAudioTracks" in audio) {
      const source = audio.getAudioTracks().find(track => track.readyState !== "ended");
      if (source) { tracks.push(source.clone()); hasAudio = true; }
    } else if (audio && hasRecordingDestination(audio.context)) {
      const destination = audio.context.createMediaStreamDestination();
      tracks.push(...destination.stream.getAudioTracks());
      audio.connect(destination);
      detachAudio = () => audio.disconnect(destination);
      hasAudio = tracks.length > 1;
    }
    const stream = new host.MediaStream(tracks);
    const bitrates = { videoBitsPerSecond: 2_000_000, audioBitsPerSecond: 128_000 };
    const candidates = mimeTypes(hasAudio).filter(type => host.MediaRecorder.isTypeSupported?.(type) !== false);
    // Some browsers advertise a compatible type but cannot instantiate it on this device.
    for (const mimeType of [...candidates, undefined]) {
      try { recorder = new host.MediaRecorder(stream, { ...bitrates, mimeType }); break; } catch { /* Try the next format. */ }
    }
    if (!recorder) throw new PlayMediaError("unsupported");
    recorder.addEventListener("dataavailable", data);
    recorder.addEventListener("stop", finished);
    recorder.addEventListener("error", failed);
    recorder.start(CHUNK_INTERVAL_MS);
    deadline = host.setTimeout(stopAtLimit, MAX_DURATION_MS);
    frame = host.requestAnimationFrame(draw);
    return { audio: hasAudio, stop, dispose: () => complete() };
  } catch (error) {
    complete();
    throw error;
  }
}

/** Same-origin initial document, no navigable app URL, audio, input, or channel. Call only on click. */
export function openPlayMirror({ host, getCanvas, title, onClose }: {
  host: Window;
  getCanvas(): HTMLCanvasElement | null;
  title: string;
  onClose(reason?: "failed"): void;
}): { close(): void } {
  const popup = host.open("", "_blank", "popup=yes,width=640,height=680");
  if (!popup || popup.closed) throw new PlayMediaError("popup");
  let owned: Document;
  try {
    if (popup.location.href !== "about:blank") throw new PlayMediaError("popup");
    owned = popup.document;
  } catch { throw new PlayMediaError("popup"); }

  let frame = 0;
  let disposed = false;
  let lastDraw = -Infinity;
  function ownsPopup() {
    try { return !popup!.closed && popup!.document === owned && popup!.location.href === "about:blank"; }
    catch { return false; }
  }
  function finish(close: boolean, reason?: "failed", notify = true) {
    if (disposed) return;
    disposed = true;
    if (ownsPopup()) {
      popup!.cancelAnimationFrame(frame);
      popup!.removeEventListener("pagehide", hide);
      if (close) popup!.close();
    }
    if (notify) onClose(reason);
  }
  const hide = () => finish(false);
  try {
    popup.opener = null;
    owned.title = title;
    const canvas = owned.createElement("canvas");
    canvas.setAttribute("aria-label", title);
    canvas.style.width = "100vw";
    canvas.style.height = "100vh";
    canvas.style.objectFit = "contain";
    owned.body.style.margin = "0";
    owned.body.style.overflow = "hidden";
    owned.body.style.background = "#000";
    owned.body.replaceChildren(canvas);
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new PlayMediaError("failed");
    popup.addEventListener("pagehide", hide, { once: true });
    function draw(now: number) {
      if (!ownsPopup()) { finish(false); return; }
      if (now - lastDraw >= 1000 / FPS - 1) {
        try {
          const source = getCanvas();
          if (source?.width && source.height) {
            const [width, height] = dimensions(source);
            if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
            copyFrame(ctx!, canvas, source);
          } else {
            ctx!.fillStyle = "#000";
            ctx!.fillRect(0, 0, canvas.width, canvas.height);
          }
        } catch { finish(true, "failed"); return; }
        lastDraw = now;
      }
      frame = popup!.requestAnimationFrame(draw);
    }
    frame = popup.requestAnimationFrame(draw);
  } catch (error) {
    finish(true, undefined, false);
    throw error;
  }
  // Don't move focus from the original controls on browsers which allow restoring it.
  try { host.focus(); } catch { /* Browser focus policy is authoritative. */ }
  return { close: () => finish(true) };
}

export function recordingFilename(blob: Blob): string {
  const extension = blob.type.startsWith("video/mp4") ? "mp4" : blob.type.startsWith("video/x-matroska") ? "mkv" : "webm";
  return `astrodx-play-${new Date().toISOString().replace(/[:.]/g, "-")}.${extension}`;
}

import { describe, expect, test } from "bun:test";
import { openPlayMirror, startPlayRecording } from "./play-media-runtime";

class Track extends EventTarget {
  stopped = false;
  stop() { this.stopped = true; }
  clone() { return new Track(); }
}
class Stream {
  constructor(public tracks: Track[] = []) {}
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks; }
}
class Recorder extends EventTarget {
  static last: Recorder;
  static isTypeSupported(type: string) { return type === "video/webm"; }
  state = "inactive";
  mimeType: string;
  constructor(public stream: Stream, public options: MediaRecorderOptions) {
    super();
    Recorder.last = this;
    this.mimeType = options.mimeType ?? "";
  }
  start(timeslice: number) { if (!timeslice) throw new Error("Chunking is required"); this.state = "recording"; }
  stop() { this.state = "inactive"; }
  data(blob: Blob) { this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: blob })); }
  finish() { this.dispatchEvent(new Event("stop")); }
}

function environment() {
  const video = new Track();
  const timers = new Map<number, { fn: () => void; ms: number }>();
  const rafs = new Map<number, FrameRequestCallback>();
  const draws: unknown[][] = [];
  let id = 1;
  const host = {
    MediaRecorder: Recorder, MediaStream: Stream, performance: { now: () => 0 },
    document: { createElement: () => target },
    setTimeout(fn: () => void, ms: number) { timers.set(id, { fn, ms }); return id++; },
    clearTimeout(timer: number) { timers.delete(timer); },
    requestAnimationFrame(fn: FrameRequestCallback) { rafs.set(id, fn); return id++; },
    cancelAnimationFrame(frame: number) { rafs.delete(frame); },
  };
  const target = {
    width: 0, height: 0,
    getContext: () => ({ fillRect() {}, drawImage: (...args: unknown[]) => draws.push(args) }),
    captureStream: () => new Stream([video]),
  };
  return { host: host as unknown as Window & typeof globalThis, target, video, timers, rafs, draws,
    source: { width: 2048, height: 1024 } as HTMLCanvasElement };
}

describe("local field recording", () => {
  test("fits the capture surface, includes only cloned game audio and waits for the final chunk", () => {
    const { host, target, source, video, rafs, draws } = environment();
    const original = new Track();
    const outcomes: unknown[] = [];
    const record = startPlayRecording({ host, canvas: source, audio: new Stream([original]) as unknown as MediaStream, onState: state => outcomes.push(state) });
    const recorder = Recorder.last;
    expect(record.audio).toBe(true);
    expect([target.width, target.height]).toEqual([1280, 640]);
    expect(draws[0]).toEqual([source, 0, 0, 1280, 640]);
    const clone = recorder.stream.tracks[1];
    expect(clone).not.toBe(original);
    recorder.data(new Blob(["middle"]));
    record.stop();
    expect(rafs.size).toBe(0);
    recorder.data(new Blob(["final"]));
    recorder.finish();
    expect(outcomes).toEqual([{ status: "stopping" }, { status: "ready", blob: expect.any(Blob), audio: true, limit: false }]);
    expect(video.stopped).toBe(true);
    expect(clone?.stopped).toBe(true);
    expect(original.stopped).toBe(false);
  });

  test("duration and finalization timers stop work; an over-cap chunk is never retained or saved", () => {
    const { host, source, video, timers } = environment();
    const outcomes: unknown[] = [];
    startPlayRecording({ host, canvas: source, audio: null, onState: state => outcomes.push(state) });
    const deadline = [...timers.values()].find(({ ms }) => ms > 60_000);
    expect(deadline).toBeDefined();
    deadline?.fn();
    expect(Recorder.last.state).toBe("inactive");
    Recorder.last.data({ size: 150 * 1024 * 1024 } as Blob);
    Recorder.last.finish();
    expect(outcomes).toEqual([{ status: "stopping" }, { status: "error", reason: "size" }]);
    expect(video.stopped).toBe(true);
    expect(timers.size).toBe(0);
  });

  test("an audio context without a media destination records the field silently", () => {
    const { host, source } = environment();
    const outcomes: unknown[] = [];
    const audio = { context: {} } as AudioNode;
    const record = startPlayRecording({ host, canvas: source, audio, onState: state => outcomes.push(state) });
    expect(record.audio).toBe(false);
    expect(Recorder.last.stream.tracks).toHaveLength(1);
    Recorder.last.data(new Blob(["clip"]));
    record.stop();
    Recorder.last.finish();
    expect(outcomes).toEqual([{ status: "stopping" }, { status: "ready", blob: expect.any(Blob), audio: false, limit: false }]);
  });

  test("disposing suppresses late results and releases only the context connection it owns", () => {
    const { host, source, video, timers, rafs } = environment();
    const original = new Track();
    const sink = { stream: new Stream([original]) };
    const calls: unknown[] = [];
    const audio = { context: { createMediaStreamDestination: () => sink },
      connect: (node: unknown) => calls.push(node), disconnect: (node: unknown) => calls.push(node) } as unknown as AudioNode;
    const record = startPlayRecording({ host, canvas: source, audio, onState: state => calls.push(state) });
    record.dispose();
    Recorder.last.data(new Blob(["late"]));
    Recorder.last.finish();
    expect(calls).toEqual([sink, sink]);
    expect(original.stopped).toBe(true);
    expect(video.stopped).toBe(true);
    expect(timers.size + rafs.size).toBe(0);
  });
});

function popupFixture() {
  const body = { style: {}, replaceChildren() {} };
  const document = { title: "", body, createElement: () => ({ style: {}, setAttribute() {}, getContext: () => ({ fillRect() {}, drawImage() {} }) }) };
  const popup = Object.assign(new EventTarget(), {
    location: { href: "about:blank" }, document, closed: false, opener: {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}, close() { this.closed = true; },
  });
  const host = { open: () => popup, focus() {} } as unknown as Window;
  return { host, popup };
}

test("only closes a still-owned popup; a replacement document is never touched", () => {
  const first = popupFixture();
  const source = { width: 500, height: 500 } as HTMLCanvasElement;
  const options = { getCanvas: () => source, title: "Mirror", onClose: () => {} };
  openPlayMirror({ ...options, host: first.host }).close();
  expect(first.popup.closed).toBe(true);
  expect(first.popup.opener).toBeNull();
  const second = popupFixture();
  const mirror = openPlayMirror({ ...options, host: second.host });
  second.popup.document = { ...second.popup.document };
  mirror.close();
  expect(second.popup.closed).toBe(false);
});

test("a blocked popup fails without starting capture", () => {
  expect(() => openPlayMirror({ host: { open: () => null } as unknown as Window,
    getCanvas: () => null, title: "Mirror", onClose: () => {} })).toThrow("popup");
});

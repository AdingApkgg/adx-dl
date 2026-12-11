import { afterEach, beforeEach, expect, test } from "bun:test";
import { AudioEngine } from "./clock";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

class FakeSource {
  buffer: AudioBuffer | null = null;
  onended: (() => void) | null = null;
  started: [number, number] | null = null;
  segmentDuration: number | undefined;
  playbackRate = { value: 1 };
  stops = 0;
  disconnected = false;
  connect() {}
  disconnect() { this.disconnected = true; }
  start(when: number, offset: number, duration?: number) { this.started = [when, offset]; this.segmentDuration = duration; }
  stop() { this.stops++; }
}

class FakeContext {
  destination = {};
  currentTime = 10;
  outputLatency = 0.04;
  baseLatency = 0.02;
  sampleRate = 48_000;
  state = "running";
  sources: FakeSource[] = [];
  closeCount = 0;
  readonly gains: Array<{ gain: { value: number }; connected: Set<unknown>; connect(node: unknown): void; disconnect(): void }> = [];
  recording = { stream: { getTracks: () => [{ stop: () => { this.recordingStopped = true; } }] } };
  recordingCreated = 0;
  recordingStopped = false;
  createGain() {
    const connected = new Set<unknown>();
    const node = { gain: { value: 1 }, connected, connect: (target: unknown) => { connected.add(target); }, disconnect: () => { connected.clear(); } };
    this.gains.push(node);
    return node;
  }
  createMediaStreamDestination() { this.recordingCreated++; return this.recording; }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  decodeAudioData = async () => ({ duration: 42 }) as AudioBuffer;
  resume = async () => { this.state = "running"; };
  async close() { this.closeCount++; this.state = "closed"; }
  getOutputTimestamp() { return { contextTime: undefined, performanceTime: undefined }; }
}

const originals = { fetch: globalThis.fetch, AudioContext: globalThis.AudioContext };
beforeEach(() => Object.assign(globalThis, {
  AudioContext: FakeContext,
  fetch: async () => new Response(new Uint8Array([1])),
}));
afterEach(() => Object.assign(globalThis, originals));

async function setup() {
  const engine = new AudioEngine();
  await engine.init();
  return { engine, ctx: engine.context as unknown as FakeContext };
}

function outcome(promise: Promise<void>): Promise<unknown> {
  return promise.then(() => "resolved", (error: unknown) => error);
}

async function within(promise: Promise<unknown>): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise((resolve) => {
      timer = setTimeout(() => resolve("pending"), 200);
    })]);
  } finally { clearTimeout(timer); }
}

test("play is awaitable, uses the output clock and disposal silences the source and closes once", async () => {
  const { engine, ctx } = await setup();
  await engine.loadTrack("/track.ogg");
  await engine.play(2);
  const source = ctx.sources[0];
  expect(source.started).toEqual([10.1, 2]);
  expect(engine.ended).toBe(false);
  expect(engine.playing).toBe(true);
  expect(engine.outputTime).toBeCloseTo(9.96);
  expect(engine.currentTime).toBeCloseTo(1.86);
  ctx.currentTime = 11;
  expect(engine.pause()).toBeCloseTo(2.86);
  expect(source.stops).toBe(1);
  expect(source.disconnected).toBe(true);
  expect(engine.currentTime).toBeCloseTo(2.86);
  expect(engine.ended).toBe(false);
  await engine.play(engine.currentTime);
  await Promise.all([engine.dispose(), engine.dispose()]);
  expect(ctx.sources[1].stops).toBe(1);
  expect(ctx.sources[1].disconnected).toBe(true);
  expect(ctx.closeCount).toBe(1);
  expect(engine.playing).toBe(false);
  expect(engine.context).toBeNull();
  expect(engine.output).toBeNull();
  expect(engine.duration).toBe(0);
  expect(await outcome(engine.play())).toMatchObject({ name: "InvalidStateError" });
});

test("render-side ended does not truncate output drain; EOF freezes at duration", async () => {
  const { engine, ctx } = await setup();
  await engine.loadTrack("/track.ogg");
  await engine.play(41);
  const source = ctx.sources[0];
  ctx.currentTime = 11.1;
  source.onended?.();
  expect(source.disconnected).toBe(true);
  expect(engine.playing).toBe(true);
  expect(engine.ended).toBe(false);
  expect(engine.endedAtOutputTime).toBeNull();
  expect(engine.currentTime).toBeCloseTo(41.96);
  ctx.currentTime = 11.15;
  expect(engine.ended).toBe(true);
  expect(engine.endedAtOutputTime).toBeCloseTo(11.1);
  expect(engine.playing).toBe(false);
  expect(engine.currentTime).toBe(42);
  ctx.currentTime = 12;
  expect(engine.currentTime).toBe(42);
  expect(engine.outputTime - engine.endedAtOutputTime!).toBeCloseTo(0.86);
  await engine.play(0, 2);
  expect(engine.ended).toBe(false);
  expect(ctx.sources[1].started).toEqual([14, 0]);
  expect(engine.currentTime).toBeCloseTo(-2.04);
  await engine.dispose();
});

test("maps preroll and natural EOF at the chosen rate, including a rate change after pause", async () => {
  const { engine, ctx } = await setup();
  await engine.loadTrack("/track.ogg");
  await engine.play(12, 2, 0.5);
  expect(ctx.sources[0].playbackRate.value).toBe(0.5);
  expect(engine.currentTime).toBeCloseTo(10.98);
  ctx.currentTime = 18.04;
  expect(engine.pause()).toBeCloseTo(15);
  await engine.play(15, 1, 2);
  expect(engine.currentTime).toBeCloseTo(12.92);
  ctx.currentTime = 32.58;
  expect(engine.currentTime).toBe(42);
  expect(engine.endedAtOutputTime).toBeCloseTo(32.54);
  await engine.dispose();
});

test("segment source and output clock stop at the same song-time boundary", async () => {
  const { engine, ctx } = await setup();
  await engine.loadTrack("/track.ogg");
  await engine.play(8, 1, 2, 12);
  const source = ctx.sources[0];
  expect(source.started).toEqual([11, 8]);
  expect(source.segmentDuration).toBe(4);
  ctx.currentTime = 13;
  source.onended?.();
  expect(engine.currentTime).toBeCloseTo(11.92);
  expect(engine.ended).toBe(false);
  ctx.currentTime = 13.05;
  expect(engine.currentTime).toBe(12);
  expect(engine.endedAtOutputTime).toBe(13);
  await engine.dispose();
});

test("decodes a local audio Blob without fetch", async () => {
  const { engine, ctx } = await setup();
  globalThis.fetch = Object.assign(() => Promise.reject(new Error("CSP blocks fetch")), { preconnect: () => {} });
  ctx.decodeAudioData = (async (bytes: ArrayBuffer) => ({ duration: new Uint8Array(bytes)[0] })) as typeof ctx.decodeAudioData;
  await engine.loadTrack(new Blob([new Uint8Array([7])]));
  expect(engine.duration).toBe(7);
  await engine.dispose();
});

test("consumes a prefetched track without fetch or decode while honoring its elapsed deadline", async () => {
  const { engine, ctx } = await setup();
  const source = { decodeAudio: async () => ({ duration: 7 }) as AudioBuffer };
  ctx.decodeAudioData = async () => { throw new Error("already decoded"); };
  await engine.loadTrack(source);
  expect(engine.duration).toBe(7);

  const controller = new AbortController();
  const result = outcome(engine.loadTrack({ decodeAudio: () => new Promise(() => {}) }, controller.signal));
  controller.abort(new DOMException("Prefetch deadline elapsed", "TimeoutError"));
  expect(await within(result)).toMatchObject({ name: "TimeoutError" });
  expect(engine.duration).toBe(0);
  await engine.dispose();
});

test("lazily routes track and independently mixed effects into one recording stream", async () => {
  const { engine, ctx } = await setup();
  const effects = engine.effectsOutput;
  expect(ctx.recordingCreated).toBe(0);
  const stream = engine.getRecordingAudio();
  expect(stream).toBe(ctx.recording.stream as unknown as MediaStream);
  expect(engine.getRecordingAudio()).toBe(stream);
  expect(ctx.recordingCreated).toBe(1);
  expect(effects).not.toBe(engine.output);
  for (const gain of ctx.gains) {
    expect(gain.connected.has(ctx.destination)).toBe(true);
    expect(gain.connected.has(ctx.recording)).toBe(true);
  }
  await engine.dispose();
  expect(ctx.recordingStopped).toBe(true);
  expect(engine.getRecordingAudio()).toBeUndefined();
});

test("play exposes resume denial and can retry from a user gesture", async () => {
  const { engine, ctx } = await setup();
  await engine.loadTrack("/track.ogg");
  ctx.state = "suspended";
  const denial = new DOMException("needs gesture", "NotAllowedError");
  ctx.resume = async () => { throw denial; };
  expect(await outcome(engine.play())).toBe(denial);
  expect(engine.playing).toBe(false);
  expect(ctx.sources).toEqual([]);
  ctx.resume = async () => { ctx.state = "running"; };
  await engine.play();
  expect(ctx.sources).toHaveLength(1);
  await engine.dispose();
});

for (const operation of ["pause", "dispose"] as const) {
  test(`${operation} rejects an in-flight play even if resume never settles`, async () => {
    const { engine, ctx } = await setup();
    await engine.loadTrack("/track.ogg");
    ctx.state = "suspended";
    const resume = deferred<void>();
    let requested = false;
    ctx.resume = () => { requested = true; return resume.promise; };
    const result = outcome(engine.play());
    expect(requested).toBe(true);
    await engine[operation]();
    expect(await within(result)).toMatchObject({ name: "AbortError" });
    resume.resolve();
    await Promise.resolve();
    expect(ctx.sources).toEqual([]);
    expect(engine.playing).toBe(false);
    await engine.dispose();
  });
}

test("external abort during decode does not publish a late buffer", async () => {
  const { engine, ctx } = await setup();
  const decoding = deferred<void>();
  const decode = deferred<AudioBuffer>();
  ctx.decodeAudioData = () => {
    decoding.resolve();
    return decode.promise;
  };
  const controller = new AbortController();
  const result = outcome(engine.loadTrack("/track.ogg", controller.signal));
  await decoding.promise;
  controller.abort();
  expect(await within(result)).toMatchObject({ name: "AbortError" });
  decode.resolve({ duration: 88 } as AudioBuffer);
  await Promise.resolve();
  expect(engine.duration).toBe(0);
  await engine.dispose();
});

test("dispose aborts a stalled load even if fetch ignores the signal", async () => {
  const { engine, ctx } = await setup();
  const fetchResult = deferred<Response>();
  let requestSignal: AbortSignal | null | undefined;
  globalThis.fetch = ((_input, init) => {
    requestSignal = init?.signal;
    return fetchResult.promise;
  }) as typeof fetch;
  const result = outcome(engine.loadTrack("/slow.ogg"));
  await engine.dispose();
  expect(requestSignal?.aborted).toBe(true);
  expect(await within(result)).toMatchObject({ name: "AbortError" });
  fetchResult.resolve(new Response(new Uint8Array([1])));
  await Promise.resolve();
  expect(ctx.closeCount).toBe(1);
  expect(engine.duration).toBe(0);
});

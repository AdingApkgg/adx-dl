import { afterEach, expect, mock, test } from "bun:test";
import { startPublicPlayLoad } from "./play-public-load";

const originalFetch = globalThis.fetch;
const identity = { chartId: "42", versionId: "selected" };
const base = "/api/v1/charts/42/versions/selected/assets";
const casUrl = `https://adxc-s3.saop.cc/${"a".repeat(64)}.flac`;
const etag = `"sha256-${"b".repeat(64)}"`;
const bytes = new Uint8Array([1, 2, 3]);
const buffer = { duration: 1, length: 48_000, numberOfChannels: 2 } as AudioBuffer;
const context = { decodeAudioData: mock(async (_bytes: ArrayBuffer) => buffer) } as Pick<AudioContext, "decodeAudioData">;

function serve(handler: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const fetcher = mock(async (url: string, init: RequestInit) => handler(url, init));
  globalThis.fetch = fetcher as unknown as typeof fetch;
  return fetcher;
}

function response(method: string | undefined, { cdn = false, version = etag } = {}) {
  const result = new Response(method === "HEAD" ? null : bytes, { headers: { etag: version } });
  if (cdn) Object.defineProperties(result, { redirected: { value: true }, url: { value: casUrl } });
  return result;
}

function calls(fetcher: ReturnType<typeof serve>) {
  return fetcher.mock.calls.map(([url, init]) => [url, init.method, init.cache]);
}

afterEach(() => { globalThis.fetch = originalFetch; });

test("starts both version-scoped GETs immediately and hands the same in-flight bytes to the decoder", async () => {
  const fetcher = serve(() => new Response(bytes));
  const load = startPublicPlayLoad(identity);
  expect(calls(fetcher)).toEqual([[`${base}/audio`, "GET", "no-store"], [`${base}/maidata`, "GET", "no-store"]]);
  const decode = mock(async (data: ArrayBuffer) => {
    expect(new Uint8Array(data)).toEqual(bytes);
    return buffer;
  });
  expect(await load.decodeAudio({ decodeAudioData: decode }, load.audioSignal)).toBe(buffer);
  expect(new Uint8Array(await load.maidata)).toEqual(bytes);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(decode).toHaveBeenCalledTimes(1);
  load.abort();
});

for (const cdn of [false, true]) {
  test(`restart rechecks the gateway before reusing ${cdn ? "CAS" : "same-origin"} decoded audio`, async () => {
    let allowHead!: () => void;
    const waiting = new Promise<void>(resolve => { allowHead = resolve; });
    const fetcher = serve(async (url, init) => {
      if (init.method === "HEAD") await waiting;
      return response(init.method, { cdn: url.endsWith("/audio") && cdn });
    });
    const initial = startPublicPlayLoad(identity);
    expect(await initial.decodeAudio(context, initial.audioSignal)).toBe(buffer);
    await initial.maidata;
    const restart = initial.restart();
    expect(initial.signal.aborted).toBe(true);
    expect(calls(fetcher).slice(2)).toEqual([[`${base}/audio`, "HEAD", "no-store"], [`${base}/maidata`, "GET", "no-store"]]);
    const decode = mock(context.decodeAudioData);
    let ready = false;
    const audio = restart.decodeAudio({ decodeAudioData: decode }, restart.audioSignal).then(value => { ready = true; return value; });
    await restart.maidata;
    expect(ready).toBe(false);
    allowHead();
    expect(await audio).toBe(buffer);
    expect(decode).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(4);
    restart.abort();
  });
}

test("revocation on restart rejects audio and cancels the sibling request without a GET retry", async () => {
  const fetcher = serve((_url, init) => {
    if (init.method === "HEAD") return new Response(null, { status: 404 });
    return response(init.method);
  });
  const initial = startPublicPlayLoad(identity);
  await initial.decodeAudio(context, initial.audioSignal);
  const restart = initial.restart();
  await expect(restart.decodeAudio(context, restart.audioSignal)).rejects.toThrow("Audio fetch failed: 404");
  expect(fetcher.mock.calls[3]?.[1].signal?.aborted).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(4);
});

const inconclusiveHead = {
  "identifies different bytes": () => response("HEAD", { version: `"sha256-${"c".repeat(64)}"` }),
  "cannot complete": () => { throw new TypeError("HEAD failed CORS"); },
  "is rejected by the CDN": () => {
    const denied = new Response(null, { status: 403 });
    Object.defineProperties(denied, { redirected: { value: true }, url: { value: casUrl } });
    return denied;
  },
};

for (const [scenario, head] of Object.entries(inconclusiveHead)) {
  test(`restart fetches full audio if HEAD ${scenario}`, async () => {
    const fetcher = serve((_url, init) => init.method === "HEAD" ? head() : response(init.method));
    const initial = startPublicPlayLoad(identity);
    await initial.decodeAudio(context, initial.audioSignal);
    const restart = initial.restart();
    const decode = mock(async () => buffer);
    expect(await restart.decodeAudio({ decodeAudioData: decode }, restart.audioSignal)).toBe(buffer);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(calls(fetcher).slice(2)).toEqual([[`${base}/audio`, "HEAD", "no-store"], [`${base}/maidata`, "GET", "no-store"], [`${base}/audio`, "GET", "no-store"]]);
    restart.abort();
  });
}

test("an expired restart cache uses a fresh GET without probing HEAD", async () => {
  const realNow = Date.now;
  const fetcher = serve((_url, init) => response(init.method));
  const initial = startPublicPlayLoad(identity);
  try {
    Date.now = () => 10_000;
    await initial.decodeAudio(context, initial.audioSignal);
    Date.now = () => 1_000_000;
    const restart = initial.restart();
    expect(calls(fetcher).slice(2)).toEqual([[`${base}/audio`, "GET", "no-store"], [`${base}/maidata`, "GET", "no-store"]]);
    restart.abort();
  } finally { Date.now = realNow; initial.abort(); }
});

test("a track beyond the decoded cache budget still plays and restarts with a fresh GET", async () => {
  const fetcher = serve((_url, init) => response(init.method));
  const initial = startPublicPlayLoad(identity);
  const large = { length: 9_000_000, numberOfChannels: 2 } as AudioBuffer;
  const decodeAudioData = mock(async () => large);
  expect(await initial.decodeAudio({ decodeAudioData }, initial.audioSignal)).toBe(large);
  const restart = initial.restart();
  expect(calls(fetcher).slice(2)).toEqual([[`${base}/audio`, "GET", "no-store"], [`${base}/maidata`, "GET", "no-store"]]);
  expect(await restart.decodeAudio({ decodeAudioData }, restart.audioSignal)).toBe(large);
  expect(decodeAudioData).toHaveBeenCalledTimes(2);
  restart.abort();
});

test("cancellation before PlayBoard attaches aborts both asset requests", async () => {
  const fetcher = serve((_url, init) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
  }));
  const load = startPublicPlayLoad(identity);
  load.abort();
  expect(fetcher.mock.calls.every(([, init]) => init.signal?.aborted)).toBe(true);
  await expect(load.maidata).rejects.toMatchObject({ name: "AbortError" });
  await expect(load.decodeAudio(context, load.audioSignal)).rejects.toMatchObject({ name: "AbortError" });
});

test("an oversized maidata stream is cancelled and aborts the sibling audio fetch", async () => {
  const cancel = mock(() => {});
  const fetcher = serve((url) => url.endsWith("/audio") ? new Promise(() => {}) : new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(1_048_577)); }, cancel,
  })));
  const load = startPublicPlayLoad(identity);
  await expect(load.maidata).rejects.toThrow("Maidata exceeds asset budget");
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]?.[1].signal?.aborted).toBe(true);
});

test("accepts full-size published assets with or without a content-length header", async () => {
  const audioLimit = 32 * 1024 * 1024;
  const maidataLimit = 1024 * 1024;
  serve(url => {
    const audio = url.endsWith("/audio");
    const size = audio ? audioLimit : maidataLimit;
    return new Response(new ReadableStream({
      start(controller) {
        const chunk = new Uint8Array(size / 4);
        for (let i = 0; i < 4; i++) controller.enqueue(chunk);
        controller.close();
      },
    }), audio ? { headers: { "content-length": String(size) } } : undefined);
  });
  const load = startPublicPlayLoad(identity);
  const decode = mock(async (data: ArrayBuffer) => {
    expect(data.byteLength).toBe(audioLimit);
    return buffer;
  });
  expect((await load.maidata).byteLength).toBe(maidataLimit);
  expect(await load.decodeAudio({ decodeAudioData: decode }, load.audioSignal)).toBe(buffer);
  expect(decode).toHaveBeenCalledTimes(1);
  load.abort();
});

test("oversized audio headers cancel the body before decoding", async () => {
  const cancel = mock(() => {});
  serve(url => url.endsWith("/audio") ? new Response(new ReadableStream({ cancel }), {
    headers: { "content-length": String(32 * 1024 * 1024 + 1) },
  }) : new Response(bytes));
  const load = startPublicPlayLoad(identity);
  const decode = mock(async () => buffer);
  await expect(load.decodeAudio({ decodeAudioData: decode }, load.audioSignal)).rejects.toThrow("Audio exceeds asset budget");
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(decode).not.toHaveBeenCalled();
});

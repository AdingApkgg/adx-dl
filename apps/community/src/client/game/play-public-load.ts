import { PUBLIC_B2_DOWNLOAD_ORIGIN, publicB2FileExtension } from "@/shared/downloads";
import { publicChartAssetUrl } from "../queries/public-charts";

const LOAD_TIMEOUT_MS = 15_000;
const HEAD_TIMEOUT_MS = 3_000;
const RESTART_TTL_MS = 3 * 60_000;
const MAX_RESTART_PCM_BYTES = 64 * 1024 * 1024;
const ASSET_BUDGET = { Audio: 32 * 1024 * 1024, Maidata: 1024 * 1024 } as const;

type Asset = keyof typeof ASSET_BUDGET;
type DecodedTrack = { buffer: AudioBuffer; key: string | undefined; expiresAt: number };
type EncodedTrack = { bytes: ArrayBuffer; key: string | undefined };
type Scope = { chartId: string; versionId: string };

export type PublicPlayLoad = {
  signal: AbortSignal;
  audioSignal: AbortSignal;
  maidata: Promise<ArrayBuffer>;
  decodeAudio(context: Pick<AudioContext, "decodeAudioData">, signal: AbortSignal): Promise<AudioBuffer>;
  restart(): PublicPlayLoad;
  abort(reason?: unknown): void;
};

async function readAsset(response: Response, asset: Asset, signal: AbortSignal): Promise<ArrayBuffer> {
  const budget = ASSET_BUDGET[asset];
  const overBudget = () => new Error(`${asset} exceeds asset budget`);
  if (signal.aborted || !response.ok || Number(response.headers.get("content-length")) > budget) {
    void response.body?.cancel().catch(() => {});
    signal.throwIfAborted();
    if (!response.ok) throw new Error(`${asset} fetch failed: ${response.status}`);
    throw overBudget();
  }
  if (!response.body) throw new Error(`${asset} body is missing`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancel = () => { void reader.cancel(signal.reason).catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      const part = await reader.read();
      signal.throwIfAborted();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > budget) throw overBudget();
      chunks.push(part.value);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

function audioKey(response: Response): string | undefined {
  if (response.redirected) {
    const prefix = `${PUBLIC_B2_DOWNLOAD_ORIGIN}/`;
    if (response.url.startsWith(prefix) && publicB2FileExtension(response.url.slice(prefix.length))) return response.url;
    return undefined;
  }
  const etag = response.headers.get("etag");
  return etag && /^"sha256-[a-f0-9]{64}"$/.test(etag) ? etag : undefined;
}

async function checkAudio(url: string, signal: AbortSignal): Promise<string | undefined> {
  const headSignal = AbortSignal.any([signal, AbortSignal.timeout(HEAD_TIMEOUT_MS)]);
  let response: Response;
  try {
    response = await fetch(url, { method: "HEAD", cache: "no-store", signal: headSignal });
  } catch {
    // A CDN may serve GET with CORS and leave HEAD unsupported.
    signal.throwIfAborted();
    return undefined;
  }
  signal.throwIfAborted();
  if (response.ok) return audioKey(response);
  if (response.redirected || response.status === 405 || response.status === 501) return undefined;
  throw new Error(`Audio fetch failed: ${response.status}`);
}

/** Start version authorization and transfers from the launch gesture, before the board can mount. */
export function startPublicPlayLoad(scope: Scope): PublicPlayLoad {
  return createLoad(scope);
}

function createLoad(scope: Scope, previous?: DecodedTrack): PublicPlayLoad {
  const controller = new AbortController();
  const { signal } = controller;
  const audioSignal = AbortSignal.any([signal, AbortSignal.timeout(LOAD_TIMEOUT_MS)]);
  const maidataSignal = AbortSignal.any([signal, AbortSignal.timeout(LOAD_TIMEOUT_MS)]);
  const audioUrl = publicChartAssetUrl(scope.chartId, scope.versionId, "audio");
  const maidataUrl = publicChartAssetUrl(scope.chartId, scope.versionId, "maidata");
  let decoded: DecodedTrack | undefined;
  let audio: Promise<EncodedTrack | DecodedTrack> | undefined;

  function abort(reason?: unknown) {
    audio = undefined;
    decoded = undefined;
    controller.abort(reason);
  }

  async function requestAudio(): Promise<EncodedTrack | DecodedTrack> {
    const cached = previous;
    previous = undefined;
    if (cached?.key && await checkAudio(audioUrl, audioSignal) === cached.key) return cached;
    audioSignal.throwIfAborted();
    const response = await fetch(audioUrl, { method: "GET", cache: "no-store", signal: audioSignal });
    return { bytes: await readAsset(response, "Audio", audioSignal), key: audioKey(response) };
  }

  // Observe errors before the lazy board consumes either promise and cancel its sibling on failure.
  audio = requestAudio();
  const maidata = (async () => readAsset(await fetch(maidataUrl, {
    method: "GET", cache: "no-store", signal: maidataSignal,
  }), "Maidata", maidataSignal))();
  void audio.catch(abort);
  void maidata.catch(abort);

  return {
    signal, audioSignal, maidata, abort,
    async decodeAudio(context, decodeSignal) {
      audioSignal.throwIfAborted();
      decodeSignal.throwIfAborted();
      if (decoded) return decoded.buffer;
      const track = await audio;
      decodeSignal.throwIfAborted();
      audioSignal.throwIfAborted();
      if (!track) throw new Error("Audio load is unavailable");
      if ("buffer" in track) decoded = track;
      else {
        const buffer = await context.decodeAudioData(track.bytes);
        decodeSignal.throwIfAborted();
        audioSignal.throwIfAborted();
        decoded = { buffer, key: track.key, expiresAt: Date.now() + RESTART_TTL_MS };
      }
      audio = undefined;
      return decoded.buffer;
    },
    restart() {
      const cached = decoded?.key && decoded.expiresAt > Date.now() &&
        decoded.buffer.length * decoded.buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT <= MAX_RESTART_PCM_BYTES
        ? decoded : undefined;
      abort();
      return createLoad(scope, cached);
    },
  };
}

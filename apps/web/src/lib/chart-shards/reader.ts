import { chartDocument } from "../chart-export";
import { makeDecoder, type Decoder } from "../chart-export/decode";
import type { ChartShard } from "./build";
import { splitSource, type Song, type SongSource } from "./source";

type Location = { group: number; hash: string };
type Group = Map<string, SongSource>;

export function chartLocations(index: ChartShard[]) {
  const locations = new Map<string, Location>();
  for (const [group, [hash, ids]] of index.entries()) {
    for (const id of ids) locations.set(id, { group, hash });
  }
  return locations;
}

const locations = chartLocations(JSON.parse(process.env.INOTE_CHART_SHARDS ?? "[]"));
const recent = new Map<string, Group>();
type Flight = { promise: Promise<Group>; readers: number; cancel: () => void };
const pending = new Map<string, Flight>();
let decoder: Promise<Decoder> | undefined;

function getDecoder() {
  decoder ??= makeDecoder(Uint8Array.from(atob(process.env.INOTE_P0_WASM ?? ""), c => c.charCodeAt(0)));
  return decoder;
}

function start({ group, hash }: Location): Flight {
  const worker = new Worker(new URL("./unpack.worker.ts", import.meta.url), { type: "module" });
  const timeout = setTimeout(() => flight.cancel(), 12_000);
  let cancel: () => void;
  const promise = new Promise<Group>((resolve, reject) => {
    cancel = () => reject(new Error("Chart shard unavailable"));
    worker.onerror = event => {
      event.preventDefault();
      cancel();
    };
    worker.onmessageerror = cancel;
    worker.onmessage = ({ data }: MessageEvent<{ songs: Song[]; logic: Uint8Array } | null>) => {
      if (!data) return cancel();
      try {
        const songs = splitSource(data.songs, data.logic);
        if (recent.size >= 3) recent.delete(recent.keys().next().value!);
        recent.set(hash, songs);
        resolve(songs);
      } catch (error) {
        reject(error);
      }
    };
    worker.postMessage({ group, hash });
  }).finally(() => {
    clearTimeout(timeout);
    worker.terminate();
    if (pending.get(hash) === flight) pending.delete(hash);
  });
  const flight = { promise, readers: 0, cancel: () => cancel() };
  pending.set(hash, flight);
  return flight;
}

async function readGroup(location: Location, signal?: AbortSignal | null) {
  signal?.throwIfAborted();
  const { hash } = location;
  const hit = recent.get(hash);
  if (hit) return hit;
  const flight = pending.get(hash) ?? start(location);
  flight.readers++;
  let abort: (() => void) | undefined;
  try {
    return signal
      ? await Promise.race([flight.promise, new Promise<never>((_, reject) => {
          abort = () => reject(signal.reason);
          signal.addEventListener("abort", abort, { once: true });
        })])
      : await flight.promise;
  } finally {
    if (abort) signal?.removeEventListener("abort", abort);
    if (--flight.readers === 0 && pending.get(hash) === flight) {
      pending.delete(hash);
      flight.cancel();
    }
  }
}

export async function readChart(id: string, signal?: AbortSignal | null) {
  const where = locations.get(id);
  if (!where) throw new Error(`Missing P0 source for ${id}`);
  const [songs, decode] = await Promise.all([readGroup(where, signal), getDecoder()]);
  signal?.throwIfAborted();
  const source = songs.get(id);
  if (!source) throw new Error(`Incorrect P0 group for ${id}`);
  const doc = chartDocument(source, decode, id);
  return {
    ma2: doc.ma2,
    json: doc.json,
    async simai() {
      const text = doc.simai();
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
      if (digest !== source.original) throw new Error("Original Simai digest mismatch");
      return text;
    },
  };
}

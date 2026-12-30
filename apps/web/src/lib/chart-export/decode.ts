import { check, playableEventCount, type Chart, type Duration, type Path } from "./logic";

type P0Exports = {
  memory: WebAssembly.Memory;
  input_ptr(): number;
  output_ptr(): number;
  decode(length: number): number;
};

// Rust validates the byte structure. The host checks exact tail timing
// with unbounded integers before exposing any chart.
// Copy out JS values synchronously. The next call reuses both WASM buffers.
export async function makeDecoder(module: Uint8Array<ArrayBuffer>) {
  const { instance } = await WebAssembly.instantiate(module, {});
  return createDecoder(instance);
}

export function createDecoder(instance: WebAssembly.Instance) {
  const wasm = instance.exports as unknown as P0Exports;
  const input = wasm.input_ptr(), output = wasm.output_ptr();
  return (bytes: Uint8Array): Chart => {
    check(bytes.length > 0 && bytes.length <= 262144, "Invalid P0 size");
    new Uint8Array(wasm.memory.buffer, input, bytes.length).set(bytes);
    const length = wasm.decode(bytes.length);
    check(length > 1, "Invalid P0 source");
    const words = new Uint32Array(wasm.memory.buffer, output, length);
    const chart: Chart = { bpm: words[0], events: [] };
    let i = 1;
    const duration = (): Duration => [words[i++], words[i++], words[i++]];
    while (i < length) {
      const tick = words[i++], kind = words[i++], position = words[i++];
      if (!kind) {
        chart.events.push({ kind: "tempo", tick, bpm: position });
        continue;
      }
      const flags = words[i++];
      if (kind === 1 || kind === 4) {
        chart.events.push({ kind: kind === 1 ? "tap" : "touch", tick, position, flags });
      } else if (kind === 2 || kind === 5) {
        chart.events.push({ kind: kind === 2 ? "hold" : "touchHold", tick, position, flags, duration: duration() });
      } else {
        check(kind === 3, "Invalid P0 event");
        const count = words[i++];
        const paths: Path[] = [];
        for (let j = 0; j < count; j++) {
          const mode = words[i++], wait = duration(), size = words[i++];
          const segments = Array.from(words.subarray(i, i + size));
          i += size;
          const durations = Array.from({ length: mode & 2 ? size : 1 }, duration);
          paths.push({ break: Boolean(mode & 1), wait, durations, segments });
        }
        chart.events.push({ kind: "slide", tick, position, flags, paths });
      }
    }
    check(i === length, "Invalid P0 event length");
    check(playableEventCount(chart) === chart.events.length, "Redundant terminal tempo");
    return chart;
  };
}

export type Decoder = Awaited<ReturnType<typeof makeDecoder>>;

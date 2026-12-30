import type { SongSource } from "../chart-shards/source";
import type { Decoder } from "./decode";
import { inoteJson, readInoteJson } from "./inote-json";
import { check, encodeLogic, type Chart } from "./logic";
import { exportMa2 } from "./ma2";
import { AmbiguousChain, readMa2 } from "./read-ma2";
import { restoreSimai } from "./restore-simai";
import { parseBody, readBodies } from "./simai";
import { simaiBody } from "./write-simai";

function verify(original: Uint8Array, chart: Chart) {
  const { bytes } = encodeLogic(chart);
  check(bytes.length === original.length && bytes.every((v, i) => original[i] === v), "Chart round-trip mismatch");
}

function checkedMa2(bytes: Uint8Array, chart: Chart) {
  let result = exportMa2(chart);
  try {
    verify(bytes, readMa2(result.text, result.segmented));
  } catch (error) {
    if (!(error instanceof AmbiguousChain)) throw error;
    // CN can point to two paths ending on the same key at the same time.
    // Preserve ownership explicitly instead of choosing one by row order.
    result = exportMa2(chart, true);
    verify(bytes, readMa2(result.text, result.segmented));
  }
  return result;
}

// All exported files come from the WASM decoder. The inverse conversions
// check the finished text against the original P0 bytes before it is served.
export function chartDocument(source: SongSource, decode: Decoder, id: string) {
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "_");
  let simaiText: string | undefined;
  return {
    simai() {
      if (simaiText !== undefined) return simaiText;
      const output = source.layout || source.original
        ? restoreSimai(source, decode)
        : [source.fields, ...Array.from(source.charts, ([slot, bytes]) =>
            `&inote_${slot}=${simaiBody(decode(bytes))}`), ""].join("\n");
      const bodies = readBodies(output);
      check(bodies.size === source.charts.size, "Unexpected difficulty");
      for (const [slot, bytes] of source.charts) {
        const body = bodies.get(slot);
        check(body, "Missing difficulty");
        verify(bytes, parseBody(body));
      }
      simaiText = output;
      return output;
    },
    ma2(slot: number) {
      const bytes = source.charts.get(slot);
      check(bytes, "Missing P0 difficulty");
      const { text, format, resolution, clock, segmented } = checkedMa2(bytes, decode(bytes));
      const filename = `${safeId}_${slot}.${format}`;
      return { filename, format, resolution, clock, segmented, blob: new Blob([text], { type: "application/octet-stream" }) };
    },
    json(slot: number) {
      const bytes = source.charts.get(slot);
      check(bytes, "Missing P0 difficulty");
      const text = inoteJson(decode(bytes));
      verify(bytes, readInoteJson(text));
      const filename = `${safeId}_${slot}.inote.json`;
      return { filename, blob: new Blob([text], { type: "application/json" }) };
    },
  };
}

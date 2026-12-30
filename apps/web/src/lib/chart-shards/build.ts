import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { createDecoder } from "../chart-export/decode";
import { restoreSimai } from "../chart-export/restore-simai";
import { GROUP_SIZE, splitSource, type Layout, type SourceGroup } from "./source";

export type ChartShard = [digest: string, ids: string[]];
const sha = (source: Uint8Array) => createHash("sha256").update(source).digest("hex");

export function withLayouts(source: string, { file, songs }: SourceGroup) {
  if (!/^\d{4}\.bin$/.test(file)) throw new Error("Invalid P0 group file");
  const bytes = readFileSync(join(source, file.replace(/\.bin$/, ".layout.json.gz")));
  const layouts: Layout[] = JSON.parse(gunzipSync(bytes, { maxOutputLength: 16 * 1024 * 1024 }).toString("utf8"));
  if (layouts.length !== songs.length) throw new Error("Wrong layout count");
  return songs.map((song, i) => ({ ...song, layout: layouts[i] }));
}

// Only the on-demand browser reader gets this compact routing table. The
// source directory is outside public/. Each transport archive has two files,
// one pure P0 payload and its separate, per-group metadata directory.
export function buildChartShards(source: string, publicDir: string, wasm?: Uint8Array): ChartShard[] {
  const code = wasm ?? readFileSync(new URL("../chart-export/p0.wasm", import.meta.url));
  const decode = createDecoder(new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(code))));
  const output = join(publicDir, "chart-shards");
  const groups: SourceGroup[] = JSON.parse(readFileSync(join(source, "index.json"), "utf8"));
  if (!groups.length) throw new Error("No binary chart sources");
  const index: ChartShard[] = [];
  const ids = new Set<string>();
  mkdirSync(output, { recursive: true });
  for (const [i, { file, songs }] of groups.entries()) {
    if (file !== `${String(i).padStart(4, "0")}.bin` || !songs.length || songs.length > GROUP_SIZE ||
        (i < groups.length - 1 && songs.length !== GROUP_SIZE)) throw new Error(`Invalid source group ${i}`);
    const logic = readFileSync(join(source, file));
    const records = withLayouts(source, { file, songs });
    const sources = splitSource(records, logic);
    for (const { id, slots } of songs) {
      if (ids.has(id)) throw new Error(`Duplicate chart ${id}`);
      ids.add(id);
      for (const [slot, , digest] of slots) {
        const bytes = sources.get(id)!.charts.get(slot)!;
        if (sha(bytes) !== digest) throw new Error(`P0 digest mismatch: ${id}/${slot}`);
      }
      const entry = sources.get(id)!;
      if (sha(strToU8(restoreSimai(entry, decode))) !== entry.original) {
        throw new Error(`Original Simai digest mismatch: ${id}`);
      }
    }
    const packed = zipSync({
      "logic.bin": logic,
      "index.json": strToU8(JSON.stringify(records)),
    }, { level: 6, mtime: new Date(2000, 0, 1) });
    const hash = sha(packed);
    writeFileSync(join(output, `${hash}.pack`), packed);
    index.push([hash, songs.map(song => song.id)]);
  }
  // Clean only generated transport assets, including the older TXT shards.
  const current = new Set(index.map(([hash]) => `${hash}.pack`));
  for (const name of readdirSync(output)) {
    if (/^[a-f0-9]{64}\.(?:pack|bin)$/.test(name) && !current.has(name)) unlinkSync(join(output, name));
  }
  return index;
}

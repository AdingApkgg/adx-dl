import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chartDocument } from "../src/lib/chart-export";
import { makeDecoder } from "../src/lib/chart-export/decode";
import { check, encodeLogic } from "../src/lib/chart-export/logic";
import { readMa2 } from "../src/lib/chart-export/read-ma2";
import { parseBody } from "../src/lib/chart-export/simai";
import { simaiBody } from "../src/lib/chart-export/write-simai";
import { withLayouts } from "../src/lib/chart-shards/build";
import { GROUP_SIZE, splitSource, type SourceGroup } from "../src/lib/chart-shards/source";

// Exercise the same WASM and downloaded bytes as the detail page. This runs
// against the binary catalog alone and does not create files in public/.
const root = fileURLToPath(new URL("../../../data/chart-logic/", import.meta.url));
const groups: SourceGroup[] = JSON.parse(readFileSync(join(root, "index.json"), "utf8"));
const wasm = readFileSync(new URL("../src/lib/chart-export/p0.wasm", import.meta.url));
const decode = await makeDecoder(Uint8Array.from(wasm));
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const totals = { standard384: 0, custom: 0, long: 0, wide: 0, ma2x: 0 };
const ids = new Set<string>();
const list = process.argv.includes("--list");
let count = 0;

for (const [i, group] of groups.entries()) {
  const { file, songs } = group;
  check(file === `${String(i).padStart(4, "0")}.bin` && songs.length <= GROUP_SIZE &&
    (i === groups.length - 1 || songs.length === GROUP_SIZE), `Invalid P0 group ${i}`);
  const sources = splitSource(withLayouts(root, group), readFileSync(join(root, file)));
  for (const { id, slots } of songs) {
    check(!ids.has(id), `Duplicate song ${id}`);
    ids.add(id);
    const source = sources.get(id)!;
    const doc = chartDocument(source, decode, id);
    for (const [slot, , digest] of slots) {
      try {
        const original = source.charts.get(slot)!;
        check(sha(original) === digest, "P0 digest mismatch");
        const { format, blob, resolution, clock, segmented } = doc.ma2(slot);
        const text = await blob.text();
        check(format !== "ma2" || !/^(?:X|INOTE_)/m.test(text), "Private command in MA2");
        const chart = readMa2(text, segmented);
        const recovered = encodeLogic(parseBody(simaiBody(chart))).bytes;
        check(Buffer.compare(original, recovered) === 0, "MA2 to Simai changed gameplay");
        const profile = format === "ma2x" ? "ma2x" : clock !== "int32" ? clock
          : resolution === 384 ? "standard384" : "custom";
        totals[profile]++;
        count++;
        if (list) console.log(JSON.stringify({ id, slot, profile, resolution, segmented, sha256: sha(Buffer.from(text)) }));
      } catch (cause) {
        throw new Error(`Could not verify ${id}/${slot}`, { cause });
      }
    }
  }
}
check(count > 0, "Empty chart catalog");
console.error(JSON.stringify({ songs: ids.size, charts: count, ...totals }));

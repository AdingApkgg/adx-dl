import type { SongSource } from "../chart-shards/source";
import type { Decoder } from "./decode";
import { check } from "./logic";
import { simaiNote } from "./write-simai";

// Layout stores delimiters, comments and spelling choices outside P0.
// Every note must come from its own decoded difficulty exactly once.
export function restoreSimai(source: SongSource, decode: Decoder) {
  const { fields, charts, layout } = source;
  check(layout?.length === charts.size, "Missing Simai layout");
  const used = new Set<number>();
  let offset = 0, text = "";
  for (const [slot, at, template, edits] of layout) {
    const bytes = charts.get(slot);
    check(bytes && !used.has(slot) && Number.isInteger(at) && at >= offset && at <= fields.length, "Invalid Simai layout");
    used.add(slot);
    const chart = decode(bytes);
    let bpm = chart.bpm;
    const notes: string[] = [];
    const ticks: number[] = [];
    for (const event of chart.events) {
      if (event.kind === "tempo") bpm = event.bpm;
      else {
        notes.push(simaiNote(event, bpm));
        ticks.push(event.tick);
      }
    }
    let n = 0, edit = 0;
    const body = template.replace(/@(!|[+-]\d+:)?/g, (_, suffix?: string) => {
      if (suffix === "!") return "@";
      const index = n + (suffix ? Number(suffix.slice(0, -1)) : 0);
      let token = notes[index];
      check(token && ticks[index] === ticks[n], "Invalid Simai chord order");
      notes[index] = "";
      if (edits[edit]?.[0] === n) {
        const [, prefix, removed, inserted] = edits[edit++];
        check(prefix >= 0 && removed >= 0 && prefix + removed <= token.length, "Invalid Simai spelling");
        token = token.slice(0, prefix) + inserted + token.slice(prefix + removed);
      }
      n++;
      return token;
    });
    check(n === notes.length && edit === edits.length, "Incomplete Simai layout");
    text += fields.slice(offset, at) + body;
    offset = at;
  }
  return text + fields.slice(offset);
}

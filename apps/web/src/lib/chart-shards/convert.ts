import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { chartDocument } from "../chart-export";
import { makeDecoder } from "../chart-export/decode";
import { check, encodeLogic, type Note } from "../chart-export/logic";
import { parseBody, type Lexeme } from "../chart-export/simai";
import { simaiNote } from "../chart-export/write-simai";
import { GROUP_SIZE, splitSource, type Layout, type Song, type SourceGroup, type Spelling } from "./source";

const digest = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const escapeTemplate = (literal: string) => literal.replaceAll("@", "@!");

// Preserve alternate spellings by recording only the differing substring
// of a note, e.g. a non-reduced ratio. No second playable chart is stored.
function spelling(index: number, encoded: string, input: string): Spelling {
  let left = 0, right = 0;
  const limit = Math.min(encoded.length, input.length);
  while (left < limit && encoded[left] === input[left]) left++;
  while (right < limit - left && encoded.at(-1 - right) === input.at(-1 - right)) right++;
  return [index, left, encoded.length - left - right, input.slice(left, input.length - right)];
}

function convertBody(header: string, body: string) {
  const lexemes: Lexeme[] = [];
  const original = parseBody(body, lexemes);
  const canonical = new Map<Note, Note>();
  const { bytes, events } = encodeLogic(original, canonical);
  const ordinals = new Map<Note, number>();
  for (const event of events) if (event.kind !== "tempo") ordinals.set(event, ordinals.size);

  // Map indices in parseBody's whitespace/comment-free input to the exact
  // UTF-16 offsets in the source, including mixed line endings and a BOM.
  const positions: number[] = [];
  for (const match of body.matchAll(/\|\|[^\r\n]*|\s+|[^\s]/g)) {
    if (match[0].length === 1 && !/\s/.test(match[0])) positions.push(match.index);
  }
  let cursor = 0, template = escapeTemplate(header);
  const edits: Spelling[] = [];
  for (const [n, { event, bpm, start, length }] of lexemes.entries()) {
    const at = positions[start], end = positions[start + length - 1] + 1;
    const note = canonical.get(event);
    check(note && at >= cursor && end <= body.length, "Missing source note");
    const index = ordinals.get(note);
    check(index !== undefined, "Invalid note order");
    const delta = index - n;
    template += escapeTemplate(body.slice(cursor, at)) + (delta ? `@${delta > 0 ? "+" : ""}${delta}:` : "@");
    const token = simaiNote(note, bpm), raw = body.slice(at, end);
    if (token !== raw) edits.push(spelling(n, token, raw));
    cursor = end;
  }
  template += escapeTemplate(body.slice(cursor));
  return { bytes, template, edits };
}

// Conversion is explicit. Site builds never regenerate or overwrite P0.
export function convertSong(id: string, text: string, parts: Uint8Array[]): Song & { layout: Layout } {
  const slots: Song["slots"] = [], layout: Layout = [];
  const headers = Array.from(text.matchAll(/^[^\S\r\n]*&[^\r\n]*/gm));
  let fields = "", offset = 0;
  for (const [i, header] of headers.entries()) {
    const match = header[0].match(/^\s*&inote_(\d+)=/i);
    if (!match) continue;
    const slot = Number(match[1]);
    check(!slots.some(entry => entry[0] === slot), "Duplicate difficulty");
    fields += text.slice(offset, header.index);
    offset = headers[i + 1]?.index ?? text.length;
    const body = text.slice(header.index + match[0].length, offset);
    const { bytes, template, edits } = convertBody(match[0], body);
    parts.push(bytes);
    slots.push([slot, bytes.length, digest(bytes)]);
    layout.push([slot, fields.length, template, edits]);
  }
  if (!slots.length) throw new Error(`No playable chart in ${id}`);
  return { id, fields: fields + text.slice(offset), slots, layout, original: digest(text) };
}

export async function convertChartSources(input: string, output: string) {
  const ids = readdirSync(input, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^\d+$/.test(entry.name))
    .map(entry => entry.name).sort();
  if (!ids.length) throw new Error("No charts to convert");
  const wasm = readFileSync(new URL("../chart-export/p0.wasm", import.meta.url));
  const decode = await makeDecoder(Uint8Array.from(wasm));
  // Always stage in a new directory. Do not overwrite edited binary sources.
  mkdirSync(output);
  const groups: SourceGroup[] = [];
  for (let offset = 0; offset < ids.length; offset += GROUP_SIZE) {
    const stem = String(groups.length).padStart(4, "0");
    const parts: Uint8Array[] = [];
    const layouts: Layout[] = [];
    const songs = ids.slice(offset, offset + GROUP_SIZE).map(id => {
      try {
        const raw = readFileSync(join(input, id, "maidata.txt"));
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
        const songParts: Uint8Array[] = [];
        const song = convertSong(id, text, songParts);
        const source = splitSource([song], Buffer.concat(songParts)).get(id)!;
        const doc = chartDocument(source, decode, id);
        const recovered = Buffer.from(doc.simai(), "utf8");
        check(raw.equals(recovered) && digest(recovered) === song.original, "Simai bytes changed");
        for (const slot of source.charts.keys()) doc.ma2(slot);
        parts.push(...songParts);
        const { layout, ...record } = song;
        layouts.push(layout);
        return record;
      } catch (cause) {
        throw new Error(`Cannot convert chart ${id}`, { cause });
      }
    });
    const file = `${stem}.bin`;
    writeFileSync(join(output, file), Buffer.concat(parts));
    writeFileSync(join(output, `${stem}.layout.json.gz`), gzipSync(JSON.stringify(layouts), { level: 9 }));
    groups.push({ file, songs });
  }
  // One record per line so changes to credits stay reviewable.
  const rows = groups.map(({ file, songs }) =>
    `{"file":${JSON.stringify(file)},"songs":[\n${songs.map(song => JSON.stringify(song)).join(",\n")}\n]}`
  );
  writeFileSync(join(output, "index.json"), `[\n${rows.join(",\n")}\n]\n`);
  return groups;
}

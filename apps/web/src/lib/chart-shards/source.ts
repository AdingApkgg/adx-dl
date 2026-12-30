// External directory. A group's .bin consists only of concatenated canonical
// P0 streams. All boundaries, identities, metadata and attribution live here.
export type Slot = [slot: number, length: number, digest: string];
export type Spelling = [note: number, prefix: number, removed: number, inserted: string];
export type Layout = [slot: number, offset: number, template: string, edits: Spelling[]][];
export type Song = { id: string; fields: string; slots: Slot[]; original?: string; layout?: Layout };
export type SourceGroup = { file: string; songs: Song[] };
export const GROUP_SIZE = 64;

export type SongSource = { fields: string; charts: Map<number, Uint8Array>; layout?: Layout; original?: string };

export function splitSource(songs: Song[], raw: Uint8Array) {
  const result = new Map<string, SongSource>();
  let offset = 0;
  for (const { id, fields, slots, layout, original } of songs) {
    if (!/^\d+$/.test(id) || result.has(id) || !slots.length || /^\s*&inote_/im.test(fields)) {
      throw new Error(`Invalid P0 song record: ${id}`);
    }
    const charts = new Map<number, Uint8Array>();
    for (const [slot, length] of slots) {
      if (!Number.isSafeInteger(slot) || slot < 0 || charts.has(slot) ||
          !Number.isSafeInteger(length) || length <= 0 || length > 262144 || offset + length > raw.byteLength) {
        throw new Error(`Invalid P0 slot: ${id}/${slot}`);
      }
      charts.set(slot, raw.subarray(offset, offset + length));
      offset += length;
    }
    if (original && (!/^[a-f0-9]{64}$/.test(original) || layout?.length !== charts.size)) {
      throw new Error(`Missing Simai layout: ${id}`);
    }
    result.set(id, { fields, charts, layout, original });
  }
  if (offset !== raw.byteLength) throw new Error("Trailing P0 data");
  return result;
}

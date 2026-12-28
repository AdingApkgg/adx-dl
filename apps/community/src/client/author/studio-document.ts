import type { ChartDifficulty } from "@/shared/charts";
import type { StudioCell, StudioTrack } from "./studio-analysis";
import type { StudioMedia } from "./studio-files";

export type StudioDocument = { source: string; media: StudioMedia };
export type Edit = { source: string; offset: number };
export const slots = [1, 2, 3, 4, 5, 6, 7] as const;
export const tools = ["Tap", "Break", "Hold", "Touch"] as const;
export type NoteTool = typeof tools[number];

function difficultyBlock(slot: ChartDifficulty, bpm: number) {
  return `&inote_${slot}=(${bpm}){8}\n,,,,,,,,\n,,,,,,,,\nE\n`;
}

export function blankStudio(title = "", artist = ""): StudioDocument {
  const source = `&title=${title}\n&artist=${artist}\n&first=0\n&lv_5=\n&des_5=\n${difficultyBlock(5, 120)}`;
  return { source, media: { audio: null, cover: null, video: null } };
}

// Change only the requested value. Preserve custom keys, inline comments and other difficulties.
type Field = "title" | "artist" | "first" | `lv_${ChartDifficulty}` | `des_${ChartDifficulty}`;
function fieldMatch(source: string, key: Field | `inote_${ChartDifficulty}`) {
  return new RegExp(`^[ \\t]*&[ \\t]*${key}[ \\t]*=`, "im").exec(source);
}

// Calculate the editable slice synchronously. The parser may still be working
// on an older revision when the next keystroke arrives.
export function scoreBody(source: string, slot: ChartDifficulty) {
  const header = fieldMatch(source, `inote_${slot}`);
  if (!header) return null;
  const start = header.index + header[0].length;
  const next = /\n[ \t]*&/g;
  next.lastIndex = start;
  const end = next.exec(source)?.index ?? source.length;
  return { start, end };
}

// Titles and artists can contain commas. Start at the first populated
// difficulty, keeping the empty first cell of a new chart writable.
export function openingPosition(source: string) {
  let first: { offset: number; slot: ChartDifficulty } | undefined;
  for (const header of source.matchAll(/^[ \t]*&[ \t]*inote_([1-7])[ \t]*=/gim)) {
    const slot = Number(header[1]) as ChartDifficulty;
    const start = header.index + header[0].length;
    first ??= { offset: start, slot };
    const prefix = /^(?:\s|\([\d.]+\)|\{[\d.]+\})*/.exec(source.slice(start))![0];
    const offset = start + prefix.length;
    if (offset < source.length && source[offset] !== "&") return { offset, slot };
  }
  return first ?? { offset: Math.max(0, source.indexOf(",")), slot: undefined };
}

export function editBody(source: string, body: { start: number; end: number }, next: Edit): Edit {
  return { source: source.slice(0, body.start) + next.source + source.slice(body.end), offset: body.start + next.offset };
}

export function fieldValue(source: string, key: Field) {
  const match = fieldMatch(source, key);
  if (!match) return "";
  const start = match.index + match[0].length, end = source.indexOf("\n", start);
  return source.slice(start, end < 0 ? undefined : end);
}

export function setField(source: string, offset: number, key: Field, value: string): Edit {
  const match = fieldMatch(source, key);
  const start = match ? match.index + match[0].length : 0;
  const end = start + fieldValue(source, key).length;
  const inserted = match ? value : `&${key}=${value}\n`;
  return { source: source.slice(0, start) + inserted + source.slice(end),
    offset: offset < start ? offset : Math.max(start, offset + inserted.length - (end - start)) };
}

export function addDifficulty(source: string, slot: ChartDifficulty, bpm: number): Edit | null {
  // Legacy charts have an implicit body. Never turn it into orphan text by appending a second one.
  if (!/^[ \t]*&[ \t]*inote_[1-7][ \t]*=/im.test(source) || fieldMatch(source, `inote_${slot}`)) return null;
  let next = source.endsWith("\n") ? source : `${source}\n`;
  if (!fieldMatch(source, `lv_${slot}`)) next += `&lv_${slot}=\n`;
  if (!fieldMatch(source, `des_${slot}`)) next += `&des_${slot}=\n`;
  const block = difficultyBlock(slot, bpm);
  return { source: next + block, offset: next.length + block.indexOf(",") };
}

export function extendGrid(source: string, end: number): Edit | null {
  const before = source.slice(0, end);
  const tail = /(?:^|[\n,])[ \t]*E,?\s*$/.exec(before);
  if (!tail) return null;
  const offset = before.lastIndexOf("E", end - 1);
  if (offset < tail.index) return null;
  const spacer = before[offset - 1] === "," ? "\n" : "";
  return { source: `${before.slice(0, offset) + spacer},,,,,,,,\n${source.slice(offset)}`, offset: offset + spacer.length };
}

type GridNote = { lane: number; text: string; tool: NoteTool };
export type GridCell = { notes: GridNote[]; start: number; end: number };

// Restrict grid edits to an unambiguous subset. A slide, a comment, a timing
// directive we don't recognize, etc. always remains available in source view.
export function gridCell(source: string, cell: Pick<StudioCell, "start" | "end">): GridCell | null {
  const raw = source.slice(cell.start, cell.end);
  if (!raw.endsWith(",")) return null;
  const prefix = /^(?:\s|\([\d.]+\)|\{\d+\})*/.exec(raw)![0];
  const body = raw.slice(prefix.length, -1).trimEnd();
  const start = cell.start + prefix.length;
  const notes: GridNote[] = [];
  for (const text of body ? body.split("/") : []) {
    const match = /^(B)?([1-8])(b|h\[\d+:\d+\])?$/.exec(text);
    if (!match || (match[1] && match[3])) return null;
    const lane = Number(match[2]);
    if (notes.some(note => note.lane === lane)) return null;
    const tool = match[1] ? "Touch" : match[3] === "b" ? "Break" : match[3] ? "Hold" : "Tap";
    notes.push({ lane, text, tool });
  }
  return { start, end: start + body.length, notes };
}

export function toggleNote(source: string, cell: GridCell, lane: number, tool: NoteTool): Edit {
  const text = tool === "Break" ? `${lane}b` : tool === "Hold" ? `${lane}h[4:1]` : tool === "Touch" ? `B${lane}` : String(lane);
  const notes = cell.notes.filter(note => note.lane !== lane).map(note => note.text);
  if (!cell.notes.some(note => note.lane === lane && note.tool === tool)) notes.push(text);
  const body = notes.join("/");
  return { source: source.slice(0, cell.start) + body + source.slice(cell.end), offset: cell.start + body.length };
}

/** Only offer the grid tempo controls for a single explicit opening clock.
 * Later BPM changes, comments and division switches remain byte-for-byte intact. */
export function openingClock(source: string, start: number) {
  const match = /^(\s*)\((\d+(?:\.\d+)?)\)\{(\d+)\}/.exec(source.slice(start));
  if (!match) return null;
  return { start: start + match[1].length, end: start + match[0].length, bpm: match[2], divisor: match[3] };
}

export function setOpeningClock(source: string, clock: NonNullable<ReturnType<typeof openingClock>>,
  bpm: string, divisor: string): Edit | null {
  if (!/^\d+(?:\.\d+)?$/.test(bpm) || !(Number(bpm) > 0) || !Number.isFinite(Number(bpm)) ||
    !/^\d+$/.test(divisor) || !(Number(divisor) > 0) || !Number.isSafeInteger(Number(divisor))) return null;
  const replacement = `(${bpm}){${divisor}}`;
  return { source: source.slice(0, clock.start) + replacement + source.slice(clock.end), offset: clock.start + replacement.length };
}

/** Tap BPM affects only the opening tempo of the selected difficulty. */
export function setTrackTempo(source: string, offset: number, slot: ChartDifficulty, bpm: number): Edit | null {
  const body = scoreBody(source, slot);
  if (!body || !Number.isFinite(bpm) || bpm <= 0 || bpm > 999) return null;
  const match = /^(\s*)(?:\(\d+(?:\.\d+)?\))?/.exec(source.slice(body.start, body.end))!;
  const start = body.start + match[1].length;
  const end = body.start + match[0].length;
  const replacement = `(${bpm})`;
  return {
    source: source.slice(0, start) + replacement + source.slice(end),
    offset: offset < start ? offset : Math.max(start, offset + replacement.length - (end - start)),
  };
}

export function cellCount(source: string, track: StudioTrack) {
  const last = track.cells.at(-1);
  return track.cells.length - (last && /^E,?$/.test(source.slice(last.start, last.end).trim()) ? 1 : 0);
}

// A tap changes only text between the timing prefix and a comma. Keep those
// spans usable while the worker parses the new snapshot, even for rapid chords.
// Playback, diagnostics and submission still wait for the authoritative parse.
export function placeNote(source: string, track: StudioTrack, index: number, lane: number, tool: NoteTool, advance: boolean) {
  const point = track.cells[index];
  const grid = point && gridCell(source, point);
  if (!grid || !Number.isInteger(lane) || lane < 1 || lane > 8) return null;
  const next = toggleNote(source, grid, lane, tool);
  const delta = next.source.length - source.length;
  const cells = delta ? track.cells.map((cell, i) => i < index ? cell : {
    ...cell, start: i === index ? cell.start : cell.start + delta, end: cell.end + delta,
  }) : track.cells;
  const removed = grid.notes.some(note => note.lane === lane && note.tool === tool);
  if (advance && !removed && index + 1 < cellCount(source, track)) next.offset = cells[index + 1].start;
  return { next, track: { ...track, end: track.end + delta, cells } };
}

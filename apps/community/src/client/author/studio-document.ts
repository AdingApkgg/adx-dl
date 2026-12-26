import type { ChartDifficulty } from "@/shared/charts";
import type { StudioCell } from "./studio-analysis";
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
type GridCell = { notes: GridNote[]; start: number; end: number };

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

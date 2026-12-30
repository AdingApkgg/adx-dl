import { check, fraction, MAX_TICK, tickClock, type Duration, type Fraction } from "./clock";

export { check, duration, MAX_TICK, type Duration } from "./clock";

// iNote P0. Only timing and playable objects go into the stream.
// The profile, difficulty, credits and digests belong to the external manifest.
export const shapes = ["-", ">", "<", "^", "v", "p", "q", "pp", "qq", "s", "z", "V", "w"];
const deltas = [0, 24, 48, 96, 192, 32, 72];
export type Path = {
  break: boolean;
  wait: Duration;
  // An unsplit chain has one total, not one implicit duration per segment.
  durations: Duration[];
  segments: number[]; // shape * 8 + end, plus (pivot + 1) in the high byte for V
};
export type Tempo = { tick: number; kind: "tempo"; bpm: number };
export type Note = { tick: number; position: number; flags: number } & (
  | { kind: "tap" | "touch" }
  | { kind: "hold" | "touchHold"; duration: Duration }
  | { kind: "slide"; paths: Path[] }
);
export type Chart = { bpm: number; events: (Tempo | Note)[] };

function writeInt(bytes: number[], n: number) {
  while (n > 127) {
    bytes.push(128 | (n & 127));
    n >>>= 7;
  }
  bytes.push(n);
}

function writeDuration(bytes: number[], q: Duration) {
  if (!q[1]) return writeInt(bytes, q[0] + 1);
  bytes.push(0);
  for (const part of q) writeInt(bytes, part);
}

function compare(a: number[], b: number[]) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function encodePath(path: Path) {
  const { wait, durations, segments } = path;
  check(segments.length > 0 && segments.length <= 256, "Invalid slide length");
  const custom = wait[0] !== 96 || wait[1] !== 0;
  const split = durations.length > 1;
  check(durations.length === 1 || durations.length === segments.length, "Invalid segment timing");
  const bytes: number[] = [];
  writeInt(bytes, (segments.length - 1) * 8 + Number(split) * 4 + Number(custom) * 2 + Number(path.break));
  if (custom) writeDuration(bytes, wait);
  for (const part of durations) writeDuration(bytes, part);
  for (const segment of segments) {
    bytes.push(segment & 255);
    if (segment > 255) bytes.push((segment >>> 8) - 1);
  }
  return bytes;
}

function encodeNote(note: Note) {
  const { kind, position, flags } = note;
  const bytes: number[] = [];
  if (kind === "touch" || kind === "touchHold") {
    check(position >= 0 && position <= 32, "Noncanonical touch position");
    bytes.push(27, position + (kind === "touchHold" ? 64 : 0) + flags * 128);
  } else {
    const type = kind === "tap" ? 0 : kind === "hold" ? 1 : 2;
    if (flags === 0) bytes.push(type * 8 + position);
    else bytes.push(24 + type, position + flags * 8);
  }
  if (kind === "hold" || kind === "touchHold") writeDuration(bytes, note.duration);
  if (note.kind === "slide") {
    check(note.paths.length > 0 && note.paths.length <= 64, "Invalid path count");
    check(flags !== 8 || note.paths.length === 1, "Headless paths have independent starts");
    const paths = note.paths.map(path => ({ path, bytes: encodePath(path) }))
      .sort((a, b) => compare(a.bytes, b.bytes));
    bytes.push(paths.length);
    for (const path of paths) bytes.push(...path.bytes);
    note = { ...note, paths: paths.map(entry => entry.path) };
  }
  return { bytes, event: note };
}

// Only a tempo strictly before an active tail affects play. Compare exact
// endpoints even when a tail and a change are less than one nanosecond apart.
export function playableEventCount(chart: Chart) {
  const { events } = chart;
  let count = events.length;
  if (events[count - 1]?.kind !== "tempo") return count;
  const clock = tickClock(chart);
  let tail = fraction(0n);
  const extend = (end: Fraction) => {
    if (end.n * tail.d > tail.n * end.d) tail = end;
  };
  for (const event of events) {
    if (event.kind === "tempo") continue;
    const head = fraction(BigInt(event.tick));
    if (event.kind === "hold" || event.kind === "touchHold") {
      extend(clock.advance(head, head, event.duration));
    } else if (event.kind === "slide") {
      for (const path of event.paths) {
        let end = clock.advance(head, head, path.wait);
        for (const q of path.durations) end = clock.advance(head, end, q);
        extend(end);
      }
    }
  }
  while (count && events[count - 1].kind === "tempo" && BigInt(events[count - 1].tick) * tail.d >= tail.n) count--;
  return count;
}

// The Simai reader supplies ticks in order, with tempo changes before notes.
// Emit a canonical model as well so both exporters see precisely the same chart.
export function encodeLogic(chart: Chart, canonicalNotes?: Map<Note, Note>) {
  const rows: { event: Tempo | Note; bytes: number[] }[] = [];
  const initial = chart.events[0];
  let bpm = initial?.kind === "tempo" && !initial.tick ? initial.bpm : chart.bpm;
  const initialBpm = bpm;
  let hasNotes = false;
  const source = chart.events;
  for (let i = 0; i < source.length;) {
    const first = source[i];
    const tick = first.tick;
    check(tick <= MAX_TICK, "Tick outside P0 range");
    if (first.kind === "tempo") {
      i++;
      if (first.bpm !== bpm) {
        bpm = first.bpm;
        const bytes = [28];
        writeInt(bytes, bpm);
        rows.push({ bytes, event: first });
      }
    }
    const chord = [];
    while (i < source.length && source[i].tick === tick) {
      const event = source[i++];
      check(event.kind !== "tempo", "Conflicting tempos");
      const encoded = encodeNote(event);
      canonicalNotes?.set(event, encoded.event);
      hasNotes = true;
      chord.push(encoded);
    }
    chord.sort((a, b) => compare(a.bytes, b.bytes));
    for (const row of chord) rows.push(row);
  }
  check(hasNotes, "Empty chart");
  const events = rows.map(row => row.event);
  const count = playableEventCount({ bpm: initialBpm, events });
  rows.length = events.length = count;

  const bytes: number[] = [];
  writeInt(bytes, initialBpm);
  let last = 0;
  for (const row of rows) {
    const delta = row.event.tick - last;
    last = row.event.tick;
    const code = deltas.indexOf(delta);
    bytes.push(row.bytes[0] | ((code < 0 ? 7 : code) << 5));
    if (code < 0) writeInt(bytes, delta);
    for (let j = 1; j < row.bytes.length; j++) bytes.push(row.bytes[j]);
    check(bytes.length <= 262144, "P0 size limit");
  }
  return { bytes: Uint8Array.from(bytes), bpm: initialBpm, events };
}

import { check, type Duration, fraction, type Fraction, tickClock } from "../chart-export/clock";
import { type Chart, type Note, shapes } from "../chart-export/logic";

// Export the public Minimai/Sonolus level contract. There are no engine
// binaries, sprites or player code here. See docs/chart-players.md.
type ObjectFields = Record<string, number | string>;
type ObjectRow = { name: string; archetype: string; fields: ObjectFields };
type Field = { name: string; value: number } | { name: string; ref: string };
export type Level = {
  bgmOffset: number;
  entities: { name: string; archetype: string; data: Field[] }[];
};

// LevelData accepts binary64 numbers. A long tempo chain can push both
// sides of an otherwise small fraction beyond 53 bits. Round the quotient
// once (nearest, ties to even), never the two operands independently.
export function levelBeats({ n, d }: Fraction) {
  if (n <= Number.MAX_SAFE_INTEGER && d <= Number.MAX_SAFE_INTEGER) return Number(n) / Number(d);
  if (n === 0n) return 0;
  let shift = 52 + d.toString(2).length - n.toString(2).length;
  // P0 bounds keep every positive duration in the normal binary64 range.
  check(shift >= 0 && shift < 1022, "Minimai duration out of range");
  let scaled = n << BigInt(shift);
  if (scaled < (d << 52n)) {
    scaled <<= 1n;
    shift++;
  }
  let significand = scaled / d;
  const twiceRemainder = (scaled % d) * 2n;
  if (twiceRemainder > d || (twiceRemainder === d && (significand & 1n))) significand++;
  return Number(significand) * 2 ** -shift;
}

function beats(from: Fraction, to: Fraction) {
  return levelBeats(fraction(to.n * from.d - from.n * to.d, from.d * to.d * 96n));
}

// The Minimai wire IDs are indexed by clockwise distance from the start.
// Each pair of mirrored tracks uses one ID plus an isMirrored bit.
const firstTrack: Record<string, number> = {
  "-": 7, ">": 1, "<": 1, "^": 1, v: 12, p: 16, q: 16, pp: 24, qq: 24, V: 31,
};

function track(start: number, part: number) {
  const shape = shapes[(part & 255) >> 3];
  const distance = ((part & 7) - start + 8) % 8;
  const upper = start <= 1 || start >= 6;
  const mirror = shape === ">" ? !upper : shape === "<" ? upper :
    shape === "V" ? ((part >> 8) - 1 - start + 8) % 8 === 2 :
    ["-", "^", "v"].includes(shape) ? distance > 4 : ["z", "q", "qq"].includes(shape);
  const delta = mirror ? (8 - distance) % 8 : distance;
  const code = shape === "s" || shape === "z" ? 36 : shape === "w" ? 37 : firstTrack[shape] + delta;
  check(code, "Unsupported slide track");
  return { track: code, isMirrored: Number(mirror) };
}

// Touch groups are the connected components of occupied adjacent sensors.
// Use P0 positions until serialization (the center is ID 17 in Minimai).
const neighbors = Array.from({ length: 33 }, (_, i) => new Set([i]));
for (let i = 0; i < 8; ++i) {
  const next = (i + 1) % 8;
  for (const [a, adjacent] of [
    [i, [8 + i, 16 + i, 16 + next, 24 + i, 24 + next]],
    [8 + i, [32, 8 + next, 24 + i, 24 + next]],
    [16 + i, [24 + i]],
  ] as const) {
    for (const b of adjacent) {
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
  }
}

type Pad = { position: number; row: ObjectRow };
function groupTouches(touches: Pad[]) {
  function assign(group: Pad[], key: string) {
    if (group.length < 3) return;
    for (const { row } of group) {
      row.fields[key] = group[0].row.name;
      row.fields[`${key}Size`] = group.length;
    }
  }
  const pending = new Set(touches.map(note => note.position));
  for (const start of pending) {
    const component = new Set([start]);
    pending.delete(start);
    for (const pos of component) {
      for (const next of neighbors[pos]) if (pending.delete(next)) component.add(next);
    }
    const group = touches.filter(pad => component.has(pad.position));
    assign(group, "group");
    assign(group.filter(pad => "holdDuration" in pad.row.fields), "holdGroup");
  }
}

function noteType(family: string, flags: number, each: boolean) {
  const ex = flags & 2 ? "Ex" : "";
  const variant = flags & 1 ? "Break" : each ? "Each" : (ex || family === "DoubleStar") ? "" : "Normal";
  return `${ex + variant + family}Note`;
}

function visible(note: Note) {
  return note.kind !== "slide" || note.flags < 8;
}

export function minimaiLevel(chart: Chart, bgmOffset: number, countInBpm: number): Level {
  check(Number.isFinite(bgmOffset) && Number.isFinite(countInBpm), "Invalid audio timing");
  const clock = tickClock(chart);
  const rows: ObjectRow[] = [];
  const lines: ObjectFields[] = [];
  function add(archetype: string, fields: ObjectFields) {
    const row = { name: String(rows.length + 1), archetype, fields };
    rows.push(row);
    return row;
  }
  add("Initialization", { countInBpm });
  add("#BPM_CHANGE", { "#BEAT": 0, "#BPM": chart.bpm / 1000 });
  for (let i = 0; i < chart.events.length;) {
    const first = chart.events[i];
    const beat = first.tick / 96;
    if (first.kind === "tempo") {
      add("#BPM_CHANGE", { "#BEAT": beat, "#BPM": first.bpm / 1000 });
      i++;
      continue;
    }
    const notes: Note[] = [];
    let paths = 0;
    const byKey = Array<number>(8).fill(0);
    while (chart.events[i]?.tick === first.tick) {
      const note = chart.events[i++];
      check(note.kind !== "tempo", "Unexpected tempo inside a chord");
      notes.push(note);
      if (note.kind === "slide") {
        paths += note.paths.length;
        byKey[note.position] += note.paths.length;
      }
    }
    const each = notes.filter(visible).length > 1;
    const pads: Pad[] = [];
    let previous: ObjectRow | undefined;
    const head = fraction(BigInt(first.tick));
    const advance = (from: Fraction, length: Duration) => clock.advance(head, from, length);
    for (const note of notes) {
      const { kind, position, flags } = note;
      const hold = "duration" in note ? { holdDuration: beats(head, advance(head, note.duration)) } : undefined;
      if (kind === "touch" || kind === "touchHold") {
        const sensor = position === 32 ? 17 : position < 16 ? position + 1 : position + 2;
        const row = add(noteType(hold ? "TouchHold" : "Touch", 0, each), {
          "#BEAT": beat, sensor, speed: 1, firework: flags, group: 0, groupSize: 0,
          ...(hold && { ...hold, holdGroup: 0, holdGroupSize: 0 }),
        });
        pads.push({ position, row });
        continue;
      }
      let key: ObjectRow | undefined;
      if (visible(note)) {
        const type = kind === "hold" ? "Hold" : kind === "tap" ?
          (flags < 4 ? "Tap" : "Star") : flags >= 4 ? "Tap" : byKey[position] > 1 ? "DoubleStar" : "Star";
        key = add(noteType(type, flags, each), {
          "#BEAT": beat, button: position + 1, speed: 1, firework: 0,
          ...(hold ?? { hasCustomRotation: Number(kind === "tap" && (flags >> 2) === 1), rotateSpeed: 0 }),
        });
        if (previous && previous.fields.button !== position + 1) lines.push({ left: previous.name, right: key.name });
        previous = key;
      }
      if (note.kind !== "slide") continue;
      for (const [branch, path] of note.paths.entries()) {
        let start = position, cursor = advance(head, path.wait);
        const waitDuration = beats(head, cursor);
        let parent: ObjectRow | undefined;
        for (const [segment, part] of path.segments.entries()) {
          const last = segment === path.segments.length - 1;
          const wire = track(start, part);
          const family = wire.track === 37 ? "WifiSlide" : "Slide";
          const type = last ? noteType(family, Number(path.break), paths > 1) : `Conn${family}Note`;
          // Total-only chains encode zero on intermediate connectors and
          // the full span on the final node. Never invent per-segment times.
          const length = path.durations.length > 1 ? path.durations[segment] : last ? path.durations[0] : null;
          const end = length ? advance(cursor, length) : cursor;
          const row = add(type, {
            "#BEAT": beat, ...wire, button: start + 1, waitDuration, slideDuration: beats(cursor, end),
            speed: 1, firework: 0, prevSlide: parent?.name ?? 0,
            headNote: !segment && !branch && key ? key.name : 0,
            ...(!last && wire.track === 37 && { nextSlideL: 0, nextSlideR: 0 }),
          });
          if (parent) parent.fields.nextSlide = row.name;
          parent = row;
          cursor = end;
          start = part & 7;
        }
      }
    }
    groupTouches(pads);
  }
  for (const line of lines) add("EachLine", line);
  return {
    bgmOffset,
    entities: rows.map(({ name, archetype, fields }) => ({
      name, archetype,
      data: Object.entries(fields).map(([name, value]) =>
        typeof value === "string" ? { name, ref: value } : { name, value }),
    })),
  };
}

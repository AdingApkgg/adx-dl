import { check, type Chart, type Duration, type Note, type Path, type Tempo } from "./logic";
import { fraction, lcm, tickClock, subtract, toFraction, type Fraction } from "./clock";

const commands = ["SI_", "", "", "", "SV_", "SUL", "SUR", "SXL", "SXR", "SSL", "SSR", "", "SF_"];
const prefix = ["NM", "BR", "EX", "BX"];
const head = ["STR", "TAP", "FADE", "POP"];
const base = 384n;
const maxInt = 2147483647n;
type Row = [at: Fraction, command: string, ...(string | number | Fraction)[]];
type Chain = { row: Row; segments: number[] };
type TimedRow = [at: bigint, command: string, ...(string | number | bigint)[]];

function slideCommand(segment: number, start: number) {
  const shape = (segment & 255) >>> 3;
  if (shape === 1 || shape === 2) return (shape === 1) === (start < 2 || start >= 6) ? "SCR" : "SCL";
  if (shape === 11) return (segment >>> 8) - 1 === (start + 6) % 8 ? "SLL" : "SLR";
  check(commands[shape], "Unknown slide shape");
  return commands[shape];
}

function ratio(value: Duration) {
  const { n, d } = toFraction(value);
  return d === 1n ? String(n) : `${n}/${d}`;
}

// For mixed authoring modes MA2X records each path's own timing mode.
function extendedPath(path: Path, start: number) {
  const segments = path.segments.map(segment => {
    const cmd = slideCommand(segment, start);
    start = segment & 7;
    return cmd + start;
  });
  return [path.break ? "BR" : "NM", ratio(path.wait), path.durations.map(ratio).join(","), segments.join(",")].join(":");
}

function extended(event: Note, tick: Fraction): Row {
  const { flags, position } = event;
  switch (event.kind) {
    case "slide":
      return [tick, "XSLIDE", position, prefix[flags & 3], head[flags >> 2],
        ...event.paths.map(path => extendedPath(path, position))];
    case "tap":
      return [tick, "XTAP", position, prefix[flags & 3], ["TAP", "STR", "SPIN"][flags >> 2]];
    case "hold":
      return [tick, "XHOLD", position, prefix[flags], ratio(event.duration)];
    case "touch":
      return [tick, "XTOUCH", position, flags];
    case "touchHold":
      return [tick, "XTOUCHHOLD", position, flags, ratio(event.duration)];
  }
}

function ordinary(event: Note, tick: Fraction, clock: ReturnType<typeof tickClock>, chains: Chain[]): Row[] | null {
  const { position, flags } = event;
  const length = (q: Duration) => subtract(clock.advance(tick, tick, q), tick);
  switch (event.kind) {
    case "tap":
      if (flags >= 8) return null;
      return [[tick, prefix[flags & 3] + (flags & 4 ? "STR" : "TAP"), position]];
    case "hold":
      return [[tick, `${prefix[flags]}HLD`, position, length(event.duration)]];
    case "touch":
    case "touchHold": {
      if (position > 32) return null;
      const lengths = event.kind === "touchHold" ? [length(event.duration)] : [];
      return [[tick, lengths.length ? "NMTHO" : "NMTTP", position % 8, ...lengths,
        "ABDEC"[position >>> 3], flags, "M1"]];
    }
    case "slide": {
      if (flags >= 12) return null;
      const rows: Row[] = [];
      if (flags < 8) rows.push([tick, prefix[flags & 3] + (flags & 4 ? "TAP" : "STR"), position]);
      for (const path of event.paths) {
        let at = tick, start = position;
        let from = clock.advance(tick, tick, path.wait);
        if (path.segments.length > 1 && path.durations.length === 1) {
          const total = subtract(clock.advance(tick, from, path.durations[0]), from);
          if (!total.n) return null;
          const first = path.segments[0];
          const row: Row = [tick, (path.break ? "BR" : "NM") + slideCommand(first, start),
            start, subtract(from, at), total, first & 7];
          chains.push({ row, segments: path.segments });
          rows.push(row);
          continue;
        }
        for (const [i, segment] of path.segments.entries()) {
          const until = clock.advance(tick, from, path.durations[i]);
          const duration = subtract(until, from);
          if (!duration.n) return null;
          const cmd = (i ? "CN" : path.break ? "BR" : "NM") + slideCommand(segment, start);
          rows.push([at, cmd, start, subtract(from, at), duration, segment & 7]);
          start = segment & 7;
          at = from = until;
        }
      }
      return rows;
    }
  }
}

const tempo = (value: number) => `${Math.floor(value / 1000)}.${String(value % 1000).padStart(3, "0")}`;
const anchor = (event: Note) => event.tick * 8 + event.position;

// A CN row is a continuation at the preceding end (tick, key). On readers
// that play a connected slide at uniform speed, only the sum of these
// lengths controls its timing. The intermediate ticks must be positive and
// have unique parents. Never use this allocation for authored segment times.
function schedule(notes: Row[], chains: Chain[], res: bigint) {
  const scaled = (x: Fraction) => {
    const n = x.n * res, d = x.d * base;
    check(n % d === 0n, "Non-integral MA2 clock");
    return n / d;
  };
  const whole = new Map(chains.map(({ row, segments }) => [row, segments]));
  const endpoints = new Set<bigint>();
  const key = (tick: bigint, button: number) => tick * 8n + BigInt(button);
  const result: TimedRow[] = [];
  const pending: { line: TimedRow; segments: number[] }[] = [];
  for (const row of notes) {
    const [at, cmd, ...fields] = row;
    const line: TimedRow = [scaled(at), cmd, ...fields.map(v => typeof v === "object" ? scaled(v) : v)];
    result.push(line);
    if (cmd.length !== 5 || cmd[2] !== "S" || cmd.endsWith("STR")) continue;
    const segments = whole.get(row);
    const end = (segments ? segments[segments.length - 1] & 7 : Number(line[5]));
    endpoints.add(key(line[0] + BigInt(line[3]) + BigInt(line[4]), end));
    if (segments) pending.push({ line, segments });
  }
  for (const item of pending) {
    const { segments } = item;
    let line = item.line;
    const total = BigInt(line[4]), share = total / BigInt(segments.length);
    if (!share) return null;
    const begin = line[0] + BigInt(line[3]);
    let at = begin;
    for (let i = 1; i < segments.length; i++) {
      const button = segments[i - 1] & 7;
      const target = begin + BigInt(i) * share;
      const limit = begin + total - BigInt(segments.length - i);
      // Prefer MuConvert's equal integer shares with the remainder last.
      // Move only a structural join if another path ends there.
      let joint = target > at ? target : at + 1n;
      while (joint <= limit && endpoints.has(key(joint, button))) joint++;
      if (joint > limit) {
        joint = target - 1n;
        while (joint > at && endpoints.has(key(joint, button))) joint--;
        if (joint <= at) return null;
      }
      endpoints.add(key(joint, button));
      line[4] = joint - at;
      const next: TimedRow = [joint, `CN${slideCommand(segments[i], button)}`, button, 0n, 0n, segments[i] & 7];
      result.push(next);
      at = joint;
      line = next;
    }
    line[4] = begin + total - at;
  }
  return result;
}

// RESOLUTION describes one measure. It need not be divisible by 384.
// Use the LCM of *reduced measure fractions*, including all tempo changes.
// Prefer 384 when possible. No field is rounded to fit a player clock.
function measureGrid(notes: Row[], changes: Tempo[]) {
  let required = 4n, ordinary = true;
  function include(value: Fraction) {
    if (value.d !== 1n) ordinary = false;
    required = lcm(required, fraction(value.n, value.d * base).d);
    check(required.toString().length <= 1024, "MA2 clock too large");
  }
  for (const change of changes) include(fraction(BigInt(change.tick)));
  for (const row of notes) {
    for (const col of row) if (typeof col === "object") include(col);
  }
  if (ordinary) return base;
  if (required < base) return lcm(required, base);
  return required;
}

function orderedAtTick(chart: Chart) {
  // A normal tap head is emitted immediately before its tracks. A separate
  // tap at the anchor of a headless path follows it. An independent star
  // at the same key as a headed slide follows the last path of that head.
  const tracks = new Set<number>(), heads = new Set<number>();
  for (const e of chart.events) {
    if (e.kind !== "slide") continue;
    tracks.add(anchor(e));
    if (e.flags < 8) heads.add(anchor(e));
  }
  const order = (e: Note) => {
    // An independent path must precede any potential owner on this key.
    if (e.kind === "slide" && e.flags === 8 && heads.has(anchor(e))) return -1;
    return Number(e.kind === "tap" && tracks.has(anchor(e)));
  };
  const notes = chart.events.filter((e): e is Note => e.kind !== "tempo");
  return notes.sort((a, b) => a.tick - b.tick || order(a) - order(b));
}

function writeMa2(chart: Chart, explicitPaths: boolean) {
  const clock = tickClock(chart);
  const changes: Tempo[] = [];
  let fast = chart.bpm, slow = chart.bpm;
  for (const event of chart.events) {
    if (event.kind !== "tempo") continue;
    changes.push(event);
    fast = Math.max(fast, event.bpm);
    slow = Math.min(slow, event.bpm);
  }
  const notes: Row[] = [], chains: Chain[] = [];
  let useExtension = false, segmented = false;
  for (const event of orderedAtTick(chart)) {
    const tick = fraction(BigInt(event.tick));
    const local: Chain[] = [];
    const rows = explicitPaths && event.kind === "slide" ? null : ordinary(event, tick, clock, local);
    if (!rows) {
      notes.push(extended(event, tick));
      useExtension = true;
    } else {
      if (event.kind === "slide" && event.paths.some(p => p.durations.length > 1)) segmented = true;
      chains.push(...local);
      notes.push(...rows);
    }
  }
  // The record format has no flag distinguishing these two authoring modes.
  if (segmented && chains.length) return null;
  let resolution = measureGrid(notes, changes);
  let scheduled = schedule(notes, chains, resolution);
  while (!scheduled) {
    resolution *= 2n;
    check(resolution.toString().length <= 1024, "MA2 clock too large");
    scheduled = schedule(notes, chains, resolution);
  }
  const fields = (tick: bigint) => [tick / resolution, tick % resolution];
  const bpm = tempo(chart.bpm);
  const lines: (string | number | bigint)[][] = [
    ...(useExtension ? [["INOTE_MA2X", 1]] : []),
    ["VERSION", "0.00.00", "1.05.00"],
    ["BPM_DEF", bpm, bpm, tempo(fast), tempo(slow)],
    ["MET_DEF", 4, 4], ["RESOLUTION", resolution], ["CLK_DEF", resolution],
    ["COMPATIBLE_CODE", useExtension ? "MA2X" : "MA2"], [], ["BPM", 0, 0, bpm],
    ...changes.map(change => ["BPM", ...fields(BigInt(change.tick) * resolution / base), tempo(change.bpm)]),
    ["MET", 0, 0, 4, 4], [],
  ];
  let wide = resolution > maxInt, long = false;
  scheduled.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  for (const [at, cmd, ...values] of scheduled) {
    let tail = at;
    for (const value of values) {
      if (typeof value === "bigint") {
        if (value > maxInt) wide = true;
        tail += value;
      }
    }
    if (tail > maxInt) long = true;
    lines.push([cmd, ...fields(at), ...values]);
  }
  return {
    text: `${lines.map(row => row.join("\t")).join("\n")}\n`,
    format: useExtension ? "ma2x" as const : "ma2" as const,
    resolution: resolution <= maxInt ? Number(resolution) : String(resolution),
    clock: wide ? "wide" as const : long ? "long" as const : "int32" as const,
    segmented,
  };
}

export function exportMa2(chart: Chart, explicitPaths = false) {
  const result = writeMa2(chart, explicitPaths) ?? writeMa2(chart, true);
  check(result, "Inconsistent MA2 slide modes");
  return result;
}

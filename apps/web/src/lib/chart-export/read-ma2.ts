import { check, MAX_TICK, type Chart, type Note, type Path } from "./logic";
import { fraction, tickClock, toDuration, type Fraction } from "./clock";

// Strict reader for the two event profiles emitted by this project. Do not
// silently ignore unknown commands, extra columns or incomplete slide links.
const prefixes = ["NM", "BR", "EX", "BX"];
const simple = ["SI_", "", "", "", "SV_", "SUL", "SUR", "SXL", "SXR", "SSL", "SSR", "", "SF_"];
const malformed = "Invalid MA2 chart";

function uint(field: string, max = 2147483647) {
  check(typeof field === "string" && /^(0|[1-9]\d{0,9})$/.test(field) && Number(field) <= max, malformed);
  return Number(field);
}

function bpm(field: string) {
  check(/^\d{1,4}\.\d{3}$/.test(field), malformed);
  const value = Number(field.replace(".", ""));
  check(value >= 1000 && value <= 5000000, malformed);
  return value;
}

function index(options: string[], field: string) {
  const i = options.indexOf(field);
  check(i >= 0, malformed);
  return i;
}

function interval(field: string) {
  const pair = /^(\d{1,15})(?:\/(\d{1,7}))?$/.exec(field);
  check(pair, malformed);
  return toDuration(fraction(BigInt(pair[1]), BigInt(pair[2] ?? "1")));
}

function segment(cmd: string, start: number, end: number) {
  if (cmd === "SCL" || cmd === "SCR") {
    return ((cmd === "SCR") === (start < 2 || start >= 6) ? 8 : 16) + end;
  }
  if (cmd === "SLL" || cmd === "SLR") {
    const mid = (start + (cmd === "SLL" ? 6 : 2)) % 8;
    const diff = (end - start + 8) % 8;
    check(cmd === "SLL" ? diff >= 1 && diff <= 4 : diff >= 4 && diff <= 7, malformed);
    return (mid + 1) * 256 + 11 * 8 + end;
  }
  check(cmd.length === 3, malformed);
  return index(simple, cmd) * 8 + end;
}

function readPath(field: string, start: number): Path {
  const parts = field.split(":");
  check(parts.length === 4 && (parts[0] === "BR" || parts[0] === "NM"), malformed);
  const durations = parts[2].split(",").map(interval);
  const segments = parts[3].split(",").map(token => {
    check(token.length === 4, malformed);
    const end = uint(token.slice(3), 7);
    const code = segment(token.slice(0, 3), start, end);
    start = end;
    return code;
  });
  check(segments.length <= 256 && (durations.length === 1 || durations.length === segments.length), malformed);
  return { break: parts[0] === "BR", wait: interval(parts[1]), durations, segments };
}

function readExtension(cmd: string, tick: number, fields: string[]): Note {
  if (cmd === "XTOUCH" || cmd === "XTOUCHHOLD") {
    // The original MA2X profile assigned 33 and 34 to aliases C1 and C2.
    const touch = { tick, position: Math.min(32, uint(fields[0], 34)), flags: uint(fields[1], 1) };
    check(fields.length === (cmd === "XTOUCH" ? 2 : 3), malformed);
    return cmd === "XTOUCH" ? { ...touch, kind: "touch" }
      : { ...touch, kind: "touchHold", duration: interval(fields[2]) };
  }
  const position = uint(fields[0], 7), mods = index(prefixes, fields[1]);
  if (cmd === "XSLIDE") {
    const mode = index(["STR", "TAP", "FADE", "POP"], fields[2]);
    check(fields.length >= 4 && fields.length <= 67 && (mode < 2 || !mods), malformed);
    const paths = fields.slice(3).map(path => readPath(path, position));
    return { tick, position, kind: "slide", flags: mode * 4 + mods, paths };
  }
  check(fields.length === 3, malformed);
  if (cmd === "XHOLD") return { tick, position, kind: "hold", flags: mods, duration: interval(fields[2]) };
  check(cmd === "XTAP", malformed);
  return { tick, position, kind: "tap", flags: index(["TAP", "STR", "SPIN"], fields[2]) * 4 + mods };
}

type Slide = Extract<Note, { kind: "slide" }>;
type Link = { path: Path; head: Fraction; depart: bigint; until: bigint };

function integer(field: string) {
  check(typeof field === "string" && /^(0|[1-9]\d{0,1023})$/.test(field), malformed);
  return BigInt(field);
}
export class AmbiguousChain extends Error {}

// Read bar, tick and duration as integers. Only the exact rational clock
// converts between musical and elapsed time across tempo boundaries.
export function readMa2(text: string, segmented = false): Chart {
  check(text.length <= 8388608, malformed);
  const rows = text.replace(/\r\n/g, "\n").trimEnd().split("\n").filter(Boolean).map(row => row.split("\t"));
  let cursor = 0;
  const extended = rows[0]?.[0] === "INOTE_MA2X";
  const requireRow = (...fields: (string | number)[]) => {
    check(rows[cursor++]?.join("\t") === fields.join("\t"), malformed);
  };
  if (extended) requireRow("INOTE_MA2X", 1);
  requireRow("VERSION", "0.00.00", "1.05.00");
  const def = rows[cursor++];
  check(def?.length === 5 && def[0] === "BPM_DEF" && def[1] === def[2], malformed);
  const chart: Chart = { bpm: bpm(def[1]), events: [] };
  requireRow("MET_DEF", 4, 4);
  const res = integer(rows[cursor]?.[1]);
  check(res >= 4n && res % 4n === 0n, malformed);
  requireRow("RESOLUTION", String(res));
  requireRow("CLK_DEF", String(res));
  requireRow("COMPATIBLE_CODE", extended ? "MA2X" : "MA2");
  requireRow("BPM", 0, 0, def[1]);
  const absolute = (row: string[]) => {
    const bar = uint(row[1], MAX_TICK), offset = integer(row[2]);
    check(offset < res, malformed);
    return BigInt(bar) * res + offset;
  };
  const instant = (ticks: bigint) => fraction(ticks * 384n, res);
  const headTick = (ticks: bigint) => {
    const { n, d } = instant(ticks);
    check(d === 1n && n <= BigInt(MAX_TICK), malformed);
    return Number(n);
  };
  let slow = chart.bpm, fast = chart.bpm;
  while (rows[cursor]?.[0] === "BPM") {
    const row = rows[cursor++];
    check(row.length === 4, malformed);
    const value = bpm(row[3]);
    fast = Math.max(fast, value);
    slow = Math.min(slow, value);
    chart.events.push({ tick: headTick(absolute(row)), kind: "tempo", bpm: value });
  }
  check(fast === bpm(def[3]) && slow === bpm(def[4]), malformed);
  requireRow("MET", 0, 0, 4, 4);
  const clock = tickClock(chart);
  const heads = new Map<bigint, Slide>();
  const links = new Map<bigint, Link | null>();
  const active: Link[] = [];
  const register = (record: Link, end: number) => {
    const join = record.until * 8n + BigInt(end);
    links.set(join, links.has(join) ? null : record);
  };
  let last = -1n, usedExtension = false;
  for (; cursor < rows.length; cursor++) {
    const row = rows[cursor], cmd = row[0], at = absolute(row), key = uint(row[3], 34);
    check(at >= last, malformed);
    last = at;
    if (cmd.startsWith("X")) {
      check(extended, malformed);
      const event = readExtension(cmd, headTick(at), row.slice(3));
      if (event.kind === "slide" && event.flags === 8) {
        for (const path of event.paths) chart.events.push({ ...event, paths: [path] });
      } else chart.events.push(event);
      usedExtension = true;
      continue;
    }
    check(cmd.length === 5 && key <= 7, malformed);
    const op = cmd.slice(2), mode = cmd.slice(0, 2);
    const link = at * 8n + BigInt(key);
    const from = instant(at);
    if (mode === "CN") {
      check(row.length === 7 && row[4] === "0", malformed);
      const previous = links.get(link);
      if (previous === null) throw new AmbiguousChain("Multiple MA2 parents");
      check(previous && previous.path.segments.length < 256, malformed);
      const end = uint(row[6], 7), until = at + integer(row[5]);
      check(until > at, malformed);
      previous.path.segments.push(segment(op, key, end));
      if (segmented) previous.path.durations.push(clock.span(previous.head, from, instant(until)));
      previous.until = until;
      links.delete(link);
      register(previous, end);
      continue;
    }
    const tick = headTick(at), flags = index(prefixes, mode);
    const length = (value: string) => clock.span(from, from, instant(at + integer(value)));
    if (op === "TAP" || op === "STR") {
      check(row.length === 4, malformed);
      // Either type can own the following tracks. An unclaimed head is a
      // standalone tap or star. Keep duplicates, including utage chords.
      const slide: Slide = { kind: "slide", tick, position: key, flags: flags + (op === "TAP" ? 4 : 0), paths: [] };
      heads.set(link, slide);
      chart.events.push(slide);
    } else if (op === "HLD") {
      check(row.length === 5, malformed);
      chart.events.push({ kind: "hold", tick, position: key, flags, duration: length(row[4]) });
    } else if (op === "TTP" || op === "THO") {
      const hold = op === "THO", col = hold ? 5 : 4;
      check(!flags && row.length === col + 3 && row[col + 2] === "M1", malformed);
      const position = index(["A", "B", "D", "E", "C"], row[col]) * 8 + key;
      check(position <= 32, malformed);
      const touch = { tick, position, flags: uint(row[col + 1], 1) };
      chart.events.push(hold ? { ...touch, kind: "touchHold", duration: length(row[4]) } : { ...touch, kind: "touch" });
    } else {
      check(row.length === 7 && flags <= 1, malformed);
      const end = uint(row[6], 7), depart = at + integer(row[4]), until = depart + integer(row[5]);
      check(until > depart, malformed);
      let owner = heads.get(link);
      if (!owner) {
        owner = { kind: "slide", tick, position: key, flags: 8, paths: [] };
        chart.events.push(owner);
      }
      check(owner.paths.length < 64, malformed);
      const path: Path = {
        break: !!flags, wait: clock.span(from, from, instant(depart)),
        durations: segmented ? [clock.span(from, instant(depart), instant(until))] : [],
        segments: [segment(op, key, end)],
      };
      owner.paths.push(path);
      const record = { head: from, path, depart, until };
      active.push(record);
      register(record, end);
    }
  }
  check(last >= 0n && extended === usedExtension, malformed);
  // Integrate once, across every tempo change. The temporary CN joins
  // need not even be representable as individual P0 durations.
  if (!segmented) {
    for (const { head, path, depart, until } of active) {
      path.durations.push(clock.span(head, instant(depart), instant(until)));
    }
  }
  for (const [i, event] of chart.events.entries()) {
    if (event.kind === "slide" && !event.paths.length) {
      chart.events[i] = { kind: "tap", tick: event.tick, position: event.position, flags: event.flags ^ 4 };
    }
  }
  // Tempo records were inserted first. Stable sort keeps them before notes.
  chart.events.sort((a, b) => a.tick - b.tick);
  return chart;
}

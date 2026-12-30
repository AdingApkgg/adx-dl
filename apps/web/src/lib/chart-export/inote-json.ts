import { type Chart, check, duration, type Duration, shapes } from "./logic";

// iNote JSON v1. Each object describes a single difficulty. A beat is 96
// ticks. All intervals use the tempo of the head, including across changes.
type Ratio = [number, number];
const taps = ["normal", "star", "spin"] as const;
const slides = ["star", "tap", "fade", "pop"] as const;
type Segment = { shape: string; end: number; via?: number };
type Branch = {
  break: boolean;
  wait: Ratio;
  segments: Segment[];
} & ({ total: Ratio } | { lengths: Ratio[] });
type Key = { key: number; break: boolean; ex: boolean };
type Sensor = { sensor: string; firework: boolean };
type Event = { at: number } & (
  | { type: "tempo"; milliBpm: number }
  | (Key & { type: "tap"; head: typeof taps[number] })
  | (Key & { type: "hold"; length: Ratio })
  | (Key & { type: "slide"; head: typeof slides[number]; paths: Branch[] })
  | (Sensor & { type: "touch" })
  | (Sensor & { type: "touchHold"; length: Ratio })
);
export type InoteChart = { milliBpm: number; events: Event[] };

function ratio([whole, n, d]: Duration): Ratio {
  const top = whole * d + n;
  check(Number.isSafeInteger(top), "Inexact iNote length");
  return [top, d];
}

function describe(event: Chart["events"][number]): Event {
  const { tick: at, kind: type } = event;
  if (type === "tempo") return { at, type, milliBpm: event.bpm };
  const { flags, position: pos } = event;
  if (type === "touch" || type === "touchHold") {
    const sensor = pos === 32 ? "C" : "ABDE"[pos >> 3] + String(pos % 8 + 1);
    const pad = { sensor, firework: Boolean(flags) };
    if (type === "touch") return { at, type, ...pad };
    check("duration" in event, "Invalid touch hold");
    return { at, type, ...pad, length: ratio(event.duration) };
  }
  const key = { key: pos + 1, break: Boolean(flags & 1), ex: Boolean(flags & 2) };
  if (type === "tap") return { at, type, ...key, head: taps[flags >> 2] };
  if (type === "hold") return { at, type, ...key, length: ratio(event.duration) };
  check(event.kind === "slide", "Invalid slide");
  return {
    at, type, ...key, head: slides[flags >> 2],
    paths: event.paths.map(path => ({
      break: path.break,
      wait: ratio(path.wait),
      ...(path.durations.length === 1
        ? { total: ratio(path.durations[0]) }
        : { lengths: path.durations.map(ratio) }),
      segments: path.segments.map(part => ({
        shape: shapes[(part & 255) >> 3],
        end: (part & 7) + 1,
        ...(part > 255 ? { via: part >> 8 } : {}),
      })),
    })),
  };
}

export function inoteJson(chart: Chart) {
  return JSON.stringify({ milliBpm: chart.bpm, events: chart.events.map(describe) } satisfies InoteChart);
}

function interval([n, d]: Ratio) {
  return duration(n, d);
}

function restore(event: Event): Chart["events"][number] {
  const { at: tick, type: kind } = event;
  if (kind === "tempo") return { tick, kind, bpm: event.milliBpm };
  if (kind === "touch" || kind === "touchHold") {
    const { sensor } = event;
    const position = sensor === "C" ? 32 : 8 * "ABDE".indexOf(sensor[0]) + Number(sensor[1]) - 1;
    const pad = { position, flags: Number(event.firework) };
    return kind === "touch" ? { tick, kind, ...pad } : { tick, kind, ...pad, duration: interval(event.length) };
  }
  const position = event.key - 1;
  const flags = Number(event.break) + 2 * Number(event.ex);
  if (kind === "tap") return { tick, kind, position, flags: flags + 4 * taps.indexOf(event.head) };
  if (kind === "hold") return { tick, kind, position, flags, duration: interval(event.length) };
  return {
    tick, kind, position, flags: flags + 4 * slides.indexOf(event.head),
    paths: event.paths.map(path => ({
      break: path.break, wait: interval(path.wait),
      durations: "total" in path ? [interval(path.total)] : path.lengths.map(interval),
      segments: path.segments.map(({ shape, end, via }) => 256 * (via ?? 0) + 8 * shapes.indexOf(shape) + end - 1),
    })),
  };
}

// Internal verification of our own output, including the textual representation.
// External tools should validate untrusted documents against the public schema first.
export function readInoteJson(text: string): Chart {
  const parsed: InoteChart = JSON.parse(text);
  const chart = { bpm: parsed.milliBpm, events: parsed.events.map(restore) };
  check(inoteJson(chart) === text, "Noncanonical iNote JSON");
  return chart;
}

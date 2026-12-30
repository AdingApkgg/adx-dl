import { check, shapes, type Chart, type Duration, type Note, type Path } from "./logic";

function gcd(a: number, b: number) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function ratio([whole, n, d]: Duration) {
  const x = whole * d + n, y = d * 384, common = gcd(x, y);
  return `[${y / common}:${x / common}]`;
}

// Simai's custom wait syntax uses seconds for both intervals. Reject values
// outside the converter's decimal precision instead of rounding a note.
function seconds([whole, n, d]: Duration, bpm: number) {
  const numerator = (BigInt(whole) * BigInt(d) + BigInt(n)) * 6250000n;
  const denominator = BigInt(d) * BigInt(bpm);
  const value = numerator / denominator;
  check(numerator % denominator === 0n && value <= 9999999999999n, "Inexact Simai seconds");
  return `${String(value / 10000n)}.${String(value % 10000n).padStart(4, "0")}`;
}

function slide(path: Path, bpm: number) {
  const split = path.durations.length > 1;
  const regular = path.wait[0] === 96 && path.wait[1] === 0;
  check(!split || regular, "Unsupported segmented delay");
  let out = "";
  for (const [i, segment] of path.segments.entries()) {
    const op = (segment & 255) >>> 3;
    out += shapes[op] + (op === 11 ? String(segment >>> 8) : "") + String((segment & 7) + 1);
    if (split) out += ratio(path.durations[i]);
  }
  if (!split) {
    out += regular ? ratio(path.durations[0])
      : `[${seconds(path.wait, bpm)}##${seconds(path.durations[0], bpm)}]`;
  }
  return out + (path.break ? "b" : "");
}

export function simaiNote(event: Note, bpm: number) {
  const { position, flags } = event;
  const key = String(position + 1);
  const mods = (flags & 1 ? "b" : "") + (flags & 2 ? "x" : "");
  switch (event.kind) {
    case "tap": return key + "$".repeat(flags >>> 2) + mods;
    case "hold": return `${key}h${mods}${ratio(event.duration)}`;
    case "slide":
      return key + ["", "@", "?", "!"][flags >>> 2] + mods + event.paths.map(path => slide(path, bpm)).join("*");
    default: {
      const pad = position < 32 ? "ABDE"[position >>> 3] + (1 + (position & 7))
        : position === 32 ? "C" : `C${position - 32}`;
      const firework = flags ? "f" : "";
      return event.kind === "touchHold" ? `${pad}h${firework}${ratio(event.duration)}` : pad + firework;
    }
  }
}

export function simaiBody({ bpm, events }: Chart) {
  let out = `(${bpm / 1000})`, tick = 0, step = 0, i = 0, line = 0;
  while (i < events.length) {
    const chord = [];
    while (i < events.length && events[i].tick === tick) {
      const event = events[i++];
      if (event.kind === "tempo") {
        bpm = event.bpm;
        out += `(${bpm / 1000})`;
      } else {
        chord.push(simaiNote(event, bpm));
      }
    }
    const gap = i < events.length ? events[i].tick - tick : 96;
    check(gap > 0, "Invalid P0 order");
    const next = gcd(gap, 384);
    if (next !== step) {
      step = next;
      out += `{${384 / step}}`;
    }
    check(out.length + gap / step <= 1048576, "Simai length limit");
    out += chord.join("/") + ",".repeat(gap / step);
    tick += gap;
    if (out.length - line >= 80) {
      out += "\n";
      line = out.length;
    }
  }
  return `${out}E`;
}

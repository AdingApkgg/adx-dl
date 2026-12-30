import { check, duration, MAX_TICK, shapes, type Chart, type Note, type Path } from "./logic";

// A lossless adapter for the notation in the catalog. The preview parser
// intentionally adds four beats of preroll and flattens some slide timings.
export function readBodies(text: string) {
  const bodies = new Map<number, string>();
  let slot: number | undefined;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r\n?|\n/)) {
    const field = line.trim();
    if (field.startsWith("&")) {
      const match = field.match(/^&inote_(\d+)=(.*)$/i);
      slot = match ? Number(match[1]) : undefined;
      if (match && slot !== undefined) {
        check(!bodies.has(slot), "Duplicate difficulty");
        bodies.set(slot, match[2]);
      }
    } else if (slot !== undefined) {
      bodies.set(slot, `${bodies.get(slot)}\n${line}`);
    }
  }
  return bodies;
}

function fixed(value: string, places: number) {
  check(/^\d+(?:\.\d+)?$/.test(value), "Invalid decimal");
  const [whole, fraction = ""] = value.split(".");
  check(whole.length <= 9 && !/[1-9]/.test(fraction.slice(places)), "Unsupported precision");
  return Number(whole + fraction.slice(0, places).padEnd(places, "0"));
}

function seconds(value: string, bpm: number) {
  return duration(fixed(value, 4) * bpm, 6250000);
}

function parseDuration(value: string, bpm: number) {
  if (value.startsWith("#")) return seconds(value.slice(1), bpm);
  const ratio = value.match(/^(\d+):(\d+)$/);
  check(ratio, "Unsupported duration");
  return duration(384 * Number(ratio[2]), Number(ratio[1]));
}

function singlePath(value: string, start: number, bpm: number): Path {
  const match = value.match(/^((?:(?:pp|qq|[-<>^vpqszw])[1-8]|V[1-8]{2})+)(b?)\[([0-9.#:]+)\](b?)$/);
  check(match && !(match[2] && match[4]), "Unsupported slide");
  const segments: number[] = [];
  let pos = start;
  for (const [, shape, keys] of match[1].matchAll(/(pp|qq|[-<>^vpsqzwV])([1-8]{1,2})/g)) {
    let op = shapes.indexOf(shape);
    const end = Number(keys.at(-1)) - 1;
    const diff = (end - pos + 8) % 8;
    if (shape === "^") {
      check(diff % 4 !== 0, "Ambiguous short arc");
      op = (diff < 4) === (pos < 2 || pos >= 6) ? 1 : 2;
    }
    if (shape === "V") {
      const pivot = Number(keys[0]) - 1;
      const valid = (pivot === (pos + 6) % 8 && diff >= 1 && diff <= 4) ||
        (pivot === (pos + 2) % 8 && diff >= 4 && diff <= 7);
      if (valid) segments.push(8 * op + end + 256 * (pivot + 1));
      else segments.push(pivot, end); // Same fallback as the preview engine.
    } else {
      segments.push(8 * op + end);
    }
    pos = end;
  }
  const parts = match[3].split("##");
  check(parts.length <= 2, "Invalid slide timing");
  return {
    break: Boolean(match[2] || match[4]),
    wait: parts.length === 2 ? seconds(parts[0], bpm) : duration(96),
    durations: [parts.length === 2 ? seconds(parts[1], bpm) : parseDuration(parts[0], bpm)],
    segments,
  };
}

function parsePath(value: string, start: number, bpm: number): Path {
  if (value.indexOf("[") === value.lastIndexOf("[")) return singlePath(value, start, bpm);

  const result: Path = { break: false, wait: duration(96), durations: [], segments: [] };
  const pattern = /((?:pp|qq|[-<>^vpqszw])[1-8]|V[1-8]{2})b?\[[0-9.:#]+\]b?/gy;
  let pos = start;
  while (pattern.lastIndex < value.length) {
    const match = pattern.exec(value);
    check(match, "Invalid segment timing");
    const part = singlePath(match[0], pos, bpm);
    check(part.segments.length === 1 && part.wait[0] === 96 && !part.wait[1] &&
      (!part.break || pattern.lastIndex === value.length), "Unsupported timed segment");
    result.segments.push(part.segments[0]);
    result.durations.push(part.durations[0]);
    pos = part.segments[0] & 7;
    result.break = part.break;
  }
  return result;
}

const flags = (value: string) => Number(value.includes("b")) + 2 * Number(value.includes("x"));

function parseNote(note: string, tick: number, bpm: number): Note {
  const touch = note.match(/^([ABCDE])([1-8]?)([hf]*)(?:\[([0-9.#:]+)\])?$/);
  if (touch) {
    const [, region, digit, mods, length] = touch;
    const hold = mods.includes("h");
    check(region === "C" ? Number(digit) <= 2 : digit, "Invalid touch position");
    check(new Set(mods).size === mods.length && (hold || !length), "Invalid touch modifiers");
    // Simai defines C, C1 and C2 as spellings of the same centre target.
    // convertBody records the original spelling in the external layout.
    const position = region === "C" ? 32 : "ABDE".indexOf(region) * 8 + Number(digit) - 1;
    const base = { tick, position, flags: Number(mods.includes("f")) };
    return hold
      ? { ...base, kind: "touchHold", duration: length ? parseDuration(length, bpm) : duration(0) }
      : { ...base, kind: "touch" };
  }
  const position = Number(note[0]) - 1;
  const tap = note.match(/^[1-8]([bx$]*)$/);
  if (tap) {
    const stars = tap[1].match(/\$/g)?.length ?? 0;
    check(stars <= 2 && !/b.*b|x.*x/.test(tap[1]), "Invalid tap modifiers");
    return { kind: "tap", tick, position, flags: flags(tap[1]) + stars * 4 };
  }
  const hold = note.match(/^[1-8]([hbx]+)(?:\[([0-9.#:]+)\])?([bx]*)$/);
  if (hold) {
    const mods = hold[1] + hold[3];
    check(mods.includes("h") && new Set(mods).size === mods.length, "Invalid hold modifiers");
    return {
      kind: "hold", tick, position, flags: flags(mods),
      duration: hold[2] ? parseDuration(hold[2], bpm) : duration(0),
    };
  }
  const slide = note.match(/^[1-8]([bx@?!]*)([-<>^vpqszVw].*)$/);
  check(slide, "Unknown note");
  const mods = slide[1];
  check(new Set(mods).size === mods.length && (mods.match(/[?!@]/g)?.length ?? 0) <= 1, "Invalid slide modifiers");
  const mode = mods.includes("@") ? 1 : mods.includes("?") ? 2 : mods.includes("!") ? 3 : 0;
  check(mode < 2 || !flags(mods), "Modifiers on a headless slide");
  const paths = slide[2].split("*").map(value => parsePath(value, position, bpm));
  return { kind: "slide", tick, position, flags: flags(mods) + mode * 4, paths };
}

export type Lexeme = { event: Note; bpm: number; start: number; length: number };

export function parseBody(body: string, lexemes?: Lexeme[]): Chart {
  const input = body.replace(/\|\|[^\r\n]*/g, "").replace(/\s/g, "");
  check(input.length <= 2 ** 20 && input.startsWith("(") && input.endsWith(",E"), "Missing tempo or end");
  let bpm = 0, initial = 0, step = 96, tick = 0;
  let offset = 0;
  const events: Chart["events"] = [];
  for (let group of input.slice(0, -2).split(",")) {
    const end = offset + group.length;
    while (group.startsWith("(") || group.startsWith("{")) {
      const control = group.match(/^(?:\((\d+(?:\.\d+)?)\)|\{(\d+)\})/);
      check(control, "Unknown timing directive");
      if (control[1]) {
        bpm = fixed(control[1], 3);
        check(bpm >= 1000 && bpm <= 5000000, "Invalid tempo");
        const previous = events.at(-1);
        if (!initial) initial = bpm;
        else if (previous?.tick === tick && previous.kind === "tempo") {
          check(previous.bpm === bpm, "Conflicting tempos");
        } else events.push({ kind: "tempo", tick, bpm });
      } else {
        step = 384 / Number(control[2]);
        check(Number.isInteger(step) && step >= 1, "Unsupported grid");
      }
      group = group.slice(control[0].length);
    }
    if (group) {
      let start = end - group.length;
      for (const note of group.split("/")) {
        if (/^[1-8]{2,}$/.test(note)) {
          for (const [i, digit] of Array.from(note).entries()) {
            const event: Note = { kind: "tap", tick, position: Number(digit) - 1, flags: 0 };
            events.push(event);
            lexemes?.push({ event, bpm, start: start + i, length: 1 });
          }
        } else {
          const event = parseNote(note, tick, bpm);
          if (event.kind === "slide" && event.flags === 8 && event.paths.length > 1) {
            // Without a head there is no shared judgement. MA2 has a separate
            // path for each branch. Keep the original '*' spelling in layout.
            const parts = note.split("*");
            let cursor = start;
            for (const [i, path] of event.paths.entries()) {
              const branch = { ...event, paths: [path] };
              const length = parts[i].length + Number(i > 0);
              events.push(branch);
              lexemes?.push({ event: branch, bpm, start: cursor, length });
              cursor += length;
            }
          } else {
            events.push(event);
            lexemes?.push({ event, bpm, start, length: note.length });
          }
        }
        start += note.length + 1;
      }
    }
    offset = end + 1;
    tick += step;
    check(tick <= MAX_TICK + 384, "Tick outside P0 range");
  }
  return { bpm: initial, events };
}

import type { Chart } from "./logic";

export const MAX_TICK = 0xffffff;
export type Duration = [whole: number, numerator: number, denominator: number];

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

export function duration(n: number, d = 1): Duration {
  check(Number.isSafeInteger(n) && n >= 0 && Number.isSafeInteger(d) && d > 0, "Invalid duration");
  let a = n, b = d;
  while (b) [a, b] = [b, a % b];
  const whole = Math.floor(n / d);
  check(whole <= MAX_TICK && d / a <= 6250000, "Duration outside P0 range");
  return [whole, (n % d) / a, d / a];
}

// This clock uses exact fractions of one P0 tick. The common factor that
// converts ticks / milli-BPM into seconds cancels in both directions.
export type Fraction = { n: bigint; d: bigint };

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a;
}

export function lcm(a: bigint, b: bigint) {
  return a / gcd(a, b) * b;
}

export function fraction(n: bigint, d = 1n): Fraction {
  check(n >= 0n && d > 0n, "Invalid tick interval");
  if (d === 1n) return { n, d };
  const factor = gcd(n, d);
  return { n: n / factor, d: d / factor };
}

export function toFraction([whole, n, d]: Duration) {
  return fraction(BigInt(whole) * BigInt(d) + BigInt(n), BigInt(d));
}

export function toDuration({ n, d }: Fraction) {
  check(n <= BigInt(Number.MAX_SAFE_INTEGER) && d <= 6250000n, "Duration outside P0 range");
  return duration(Number(n), Number(d));
}

function add(a: Fraction, b: Fraction) {
  return fraction(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function subtract(a: Fraction, b: Fraction) {
  return fraction(a.n * b.d - b.n * a.d, a.d * b.d);
}

function before(a: Fraction, b: Fraction) {
  return a.n * b.d < b.n * a.d;
}

type Point = { tick: Fraction; time: Fraction; bpm: bigint };

// Look up a tempo using exact absolute time or exact musical position.
// Intervals are measured in the head tempo even across several BPM changes.
export function tickClock(chart: Chart) {
  const zero = fraction(0n);
  const points: Point[] = [{ tick: zero, time: zero, bpm: BigInt(chart.bpm) }];
  function at(axis: "tick" | "time", value: Fraction) {
    let low = 0, high = points.length;
    while (high - low > 1) {
      const mid = (low + high) >>> 1;
      if (before(value, points[mid][axis])) high = mid;
      else low = mid;
    }
    return points[low];
  }
  function time(tick: Fraction) {
    const base = at("tick", tick);
    const delta = subtract(tick, base.tick);
    return add(base.time, fraction(delta.n, delta.d * base.bpm));
  }
  for (const event of chart.events) {
    if (event.kind !== "tempo") continue;
    const tick = fraction(BigInt(event.tick));
    check(before(points[points.length - 1].tick, tick), "Invalid tempo map");
    points.push({ tick, time: time(tick), bpm: BigInt(event.bpm) });
  }
  return {
    advance(head: Fraction, from: Fraction, length: Duration) {
      const q = toFraction(length);
      if (points.length === 1) return add(from, q);
      const target = add(time(from), fraction(q.n, q.d * at("tick", head).bpm));
      const base = at("time", target);
      const diff = subtract(target, base.time);
      return add(base.tick, fraction(diff.n * base.bpm, diff.d));
    },
    span(head: Fraction, from: Fraction, until: Fraction) {
      if (points.length === 1) return toDuration(subtract(until, from));
      const diff = subtract(time(until), time(from));
      return toDuration(fraction(diff.n * at("tick", head).bpm, diff.d));
    },
  };
}

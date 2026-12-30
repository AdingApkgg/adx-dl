// 本地补丁。用原始整数 tick 和十进制 BPM 计算时间，避免靠两个浮点时间戳
// 相减求时长。只有交给引擎现有的毫秒接口时才生成 number。
type Ratio = { n: bigint; d: bigint };

function ratio(n: bigint, d: bigint): Ratio {
  let a = n < 0n ? -n : n;
  let b = d;
  while (b) [a, b] = [b, a % b];
  return { n: n / a, d: d / a };
}

function advance(base: Ratio, rate: Ratio, ticks: bigint) {
  return ratio(base.n * rate.d + ticks * rate.n * base.d, base.d * rate.d);
}

// 分子或分母超出安全整数范围时，直接从精确商生成 binary64，避免大数
// 分别转成 Infinity 或因为两次转换出现末位差异。时间轴本身始终保留分数。
function asNumber({ n, d }: Ratio) {
  const limit = 9007199254740991n;
  if (n === 0n || (n >= -limit && n <= limit && d <= limit)) return Number(n) / Number(d);
  const sign = n < 0n ? -1 : 1;
  if (n < 0n) n = -n;
  let shift = 53 + d.toString(2).length - n.toString(2).length;
  if (shift >= 0) n <<= BigInt(shift);
  else d <<= BigInt(-shift);
  if (n >= d << 53n) {
    d <<= 1n;
    shift--;
  }
  const bits = n / d;
  const twice = (n % d) * 2n;
  const even = twice > d || (twice === d && (bits & 1n) === 1n) ? bits + 1n : bits;
  return sign * Number(even) * 2 ** -shift;
}

export function tickRatio(tick: bigint, resolution: bigint) {
  return asNumber(ratio(tick, resolution));
}

function tickRate(bpm: number, resolution: bigint) {
  const [digits, exp = "0"] = String(bpm).split("e");
  const [integer, decimals = ""] = digits.split(".");
  const places = decimals.length - Number(exp);
  const period = 240000n * 10n ** BigInt(Math.max(0, places));
  const speed = BigInt(integer + decimals) * 10n ** BigInt(Math.max(0, -places));
  return ratio(period, speed * resolution);
}

export function makeMa2Clock(resolution: bigint, tempos: { tick: bigint; bpm: number }[]) {
  if (resolution <= 0n || !tempos.length ||
    tempos.some(point => !Number.isFinite(point.bpm) || point.bpm <= 0)) {
    throw new Error("MA2 计时参数无效");
  }
  const points: { tick: bigint; bpm: number; time: Ratio; rate: Ratio }[] = [];
  for (const { tick, bpm } of tempos) {
    const prev = points.at(-1);
    const rate = tickRate(bpm, resolution);
    // 引擎在谱面前补一小节，和谱内时间相加后再转换成毫秒。
    const time = prev ? advance(prev.time, prev.rate, tick - prev.tick)
      : advance({ n: 0n, d: 1n }, rate, resolution + tick);
    points.push({ tick, bpm, rate, time });
  }
  function pointAt(tick: bigint) {
    let low = 0, high = points.length;
    while (high - low > 1) {
      const mid = (low + high) >>> 1;
      if (points[mid].tick <= tick) low = mid;
      else high = mid;
    }
    return points[low];
  }
  return {
    at(tick: bigint) {
      const base = pointAt(tick);
      return { ms: asNumber(advance(base.time, base.rate, tick - base.tick)), bpm: base.bpm };
    },
    span(tick: bigint, length: bigint) {
      const start = pointAt(tick), end = pointAt(tick + length);
      if (start === end) return asNumber(ratio(length * start.rate.n, start.rate.d));
      const a = advance(start.time, start.rate, tick - start.tick);
      const b = advance(end.time, end.rate, tick + length - end.tick);
      return asNumber(ratio(b.n * a.d - a.n * b.d, b.d * a.d));
    },
  };
}

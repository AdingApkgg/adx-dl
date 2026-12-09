/**
 * Slide geometry — ported from the Lxns maimai-chart-engine `renderers/SlideRenderer.ts`
 * (MIT; see NOTICE). These helpers return points and polygons without owning a renderer.
 *
 * Template data (`SLIDE_BARS`) lives on a unit disc: button ring radius 1, centre at the origin,
 * canvas y-down, authored for `startPos = 1`. Everything here maps that onto the app's playfield.
 */
import { SLIDE_BARS } from '../../../../../../packages/maimai-chart-engine/src/utils/slideBars';
import { detectSlideShape, SLIDE_AREA_STEP_MAP } from '../../../../../../packages/maimai-chart-engine/src/utils/slideAreaSteps';
import type {
  ButtonPosition,
  SlideArcLutPoint,
  SlideSegment,
} from '../../../../../../packages/maimai-chart-engine/src/types';

export interface Pt { x: number; y: number }
export interface Bar extends Pt { angle: number }
export interface Layout { cx: number; cy: number; radius: number }

/* Arrow proportions, upstream utils/constants.ts (design radius 300). */
const ARROW_ACROSS = 44.6 / 300;
const ARROW_ALONG = 12.2 / 300;
const ARROW_THICK = 16.6 / 300;
const ARROW_PAD = 9.5 / 300;

/** Canvas-native angle of an outer button (0 = 3 o'clock, clockwise on screen). */
export function buttonAngle(b: number): number {
  return (-5 / 8 + b / 4) * Math.PI;
}

export function buttonPos(b: number, L: Layout, radius = L.radius): Pt {
  const a = buttonAngle(b);
  return { x: L.cx + radius * Math.cos(a), y: L.cy + radius * Math.sin(a) };
}

/* ───────────────────────── bar chain ───────────────────────── */

// The shared renderer has its own caches on the very same segment objects.
// Keep the judge's geometry separate, and cache on origin as well as radius.
type GeometryCache<T> = WeakMap<SlideSegment, { layout: Layout; value: T }>;
const chains: GeometryCache<Bar[]> = new WeakMap();
const luts: GeometryCache<readonly SlideArcLutPoint[]> = new WeakMap();

function cachedGeometry<T>(cache: GeometryCache<T>, seg: SlideSegment, L: Layout): T | undefined {
  const entry = cache.get(seg);
  if (entry && entry.layout.cx === L.cx && entry.layout.cy === L.cy && entry.layout.radius === L.radius) {
    return entry.value;
  }
}

/** Transform a segment's template bars into canvas coordinates. */
export function barChain(seg: SlideSegment, L: Layout): Bar[] | null {
  const shape = detectSlideShape(seg.type, seg.startPos, seg.endPos, seg.midPos);
  if (!shape) return null;
  const bars = SLIDE_BARS[shape.shape];
  if (!bars) return null;

  const cached = cachedGeometry(chains, seg, L);
  if (cached) return cached;

  // Templates are drawn for startPos 1; mirroring flips button 1 onto button 8, hence the -1.
  const rot = ((seg.startPos - (shape.mirror ? 0 : 1)) * Math.PI) / 4;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const r = L.radius;

  // Arc bars snap onto a π/32 grid so π/4 rotations of overlapping shapes line up exactly.
  const isCircle = shape.shape.startsWith('circle');
  const GRID_PER_PI = 32;
  // Straight bars are projected onto the chord to drop the source data's sideways drift.
  const isLine = shape.shape.startsWith('line');
  const lfx = shape.mirror ? -bars[0].x : bars[0].x;
  const lfy = bars[0].y;
  const lineDx = (shape.mirror ? -bars[bars.length - 1].x : bars[bars.length - 1].x) - lfx;
  const lineDy = bars[bars.length - 1].y - lfy;
  const lineLen2 = lineDx * lineDx + lineDy * lineDy || 1;

  const chain: Bar[] = bars.map((bar) => {
    let bx = shape.mirror ? -bar.x : bar.x;
    let by = bar.y;
    if (isCircle) {
      const angle = Math.atan2(by, bx);
      const snapped = Math.round((angle * GRID_PER_PI) / Math.PI) * (Math.PI / GRID_PER_PI);
      bx = Math.cos(snapped);
      by = Math.sin(snapped);
    } else if (isLine) {
      const t = ((bx - lfx) * lineDx + (by - lfy) * lineDy) / lineLen2;
      bx = lfx + t * lineDx;
      by = lfy + t * lineDy;
    }
    const baked = (shape.mirror ? Math.PI - bar.r : bar.r) + rot;
    return {
      x: L.cx + r * (bx * cosR - by * sinR),
      y: L.cy + r * (bx * sinR + by * cosR),
      angle: baked,
    };
  });

  const isCup = seg.type === 'p' || seg.type === 'q' || seg.type === 'pp' || seg.type === 'qq';
  if ((isCup || isCircle) && chain.length >= 2) applyGameArrowAngles(chain);

  chains.set(seg, { layout: { ...L }, value: chain });
  return chain;
}

function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + angleDelta(a, b) * t;
}

/** Cup/arc arrows follow the chain itself (bisector-smoothed) rather than the baked template angle. */
function applyGameArrowAngles(chain: Bar[]): void {
  const n = chain.length;
  const seg = new Array<number>(n);
  for (let i = 0; i < n - 1; i++) {
    seg[i] = Math.atan2(chain[i + 1].y - chain[i].y, chain[i + 1].x - chain[i].x);
  }
  seg[n - 1] = seg[n - 2];
  chain[0].angle = seg[0];
  for (let l = 1; l < n - 1; l++) chain[l].angle = lerpAngle(chain[l - 1].angle, seg[l], 0.5);
  chain[n - 1].angle = seg[n - 1];
}

/* ───────────────────────── chunky disappearance ───────────────────────── */

/** Leading bars already swallowed at this progress (non-uniform chunks, per shape). */
export function hiddenBarCount(seg: SlideSegment, progress: number): number {
  const shape = detectSlideShape(seg.type, seg.startPos, seg.endPos, seg.midPos);
  if (!shape) return 0;
  const steps = SLIDE_AREA_STEP_MAP[shape.shape];
  if (!steps || steps.length < 2) return 0;
  const i = Math.min(steps.length - 1, Math.floor(Math.max(0, progress) * (steps.length - 1)));
  return steps[i];
}

/**
 * Still-visible bars, ordered far-to-near so later draws sit on top.
 * Chained segments get one extra arrow extrapolated through the junction, otherwise both sides
 * inset and leave a gap at the corner.
 */
export function visibleBars(
  seg: SlideSegment,
  hidden: number,
  isJunctionEnd: boolean,
  L: Layout,
): Bar[] {
  const chain = barChain(seg, L);
  if (!chain) return [];
  const usePrecomputed = seg.type !== '-';
  const out: Bar[] = [];
  const last = chain.length - 1;

  if (isJunctionEnd && chain.length >= 2 && hidden < chain.length) {
    const a = chain[last];
    const b = chain[last - 1];
    const jx = 2 * a.x - b.x;
    const jy = 2 * a.y - b.y;
    if (Math.hypot(jx - L.cx, jy - L.cy) <= L.radius) {
      out.push({ x: jx, y: jy, angle: usePrecomputed ? a.angle : Math.atan2(a.y - b.y, a.x - b.x) });
    }
  }

  for (let i = last; i >= hidden; i--) {
    let angle: number;
    if (usePrecomputed) {
      angle = chain[i].angle;
    } else {
      const lo = Math.max(0, i - 1);
      const hi = Math.min(last, i + 1);
      angle = Math.atan2(chain[hi].y - chain[lo].y, chain[hi].x - chain[lo].x);
    }
    out.push({ x: chain[i].x, y: chain[i].y, angle });
  }
  return out;
}

/**
 * The hollow chevron drawn for one bar, as a flat [x0,y0,x1,y1,…] polygon.
 * Six vertices: outer triangle, then the inner edge offset along the angle bisector.
 */
export function arrowPolygon(bar: Bar, radius: number): number[] | null {
  const across = ARROW_ACROSS * radius;
  const along = ARROW_ALONG * radius;
  const thick = ARROW_THICK * radius;
  const pad = ARROW_PAD * radius;
  const cos = Math.cos(bar.angle);
  const sin = Math.sin(bar.angle);
  const ax = bar.x + cos * pad;
  const ay = bar.y + sin * pad;

  const x1 = ax + cos * (-along / 2) - sin * (-across / 2);
  const y1 = ay + sin * (-along / 2) + cos * (-across / 2);
  const x2 = ax + cos * (along / 2);
  const y2 = ay + sin * (along / 2);
  const x3 = ax + cos * (-along / 2) - sin * (across / 2);
  const y3 = ay + sin * (-along / 2) + cos * (across / 2);

  const bp = bisector(x1, y1, x2, y2, x3, y3, thick);
  if (!bp) return null;
  const { bx, by } = bp;
  return [x2, y2, x3, y3, bx + x3 - x2, by + y3 - y2, bx, by, bx + x1 - x2, by + y1 - y2, x1, y1];
}

function bisector(
  x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, width: number,
): { bx: number; by: number } | null {
  const rLen = Math.hypot(x1 - x2, y1 - y2);
  const lLen = Math.hypot(x3 - x2, y3 - y2);
  if (rLen === 0 || lLen === 0) return null;
  const cosA = Math.max(-1, Math.min(1,
    ((x1 - x2) * (x3 - x2) + (y1 - y2) * (y3 - y2)) / (rLen * lLen)));
  const sinHalf = Math.sqrt((1 - cosA) / 2);
  if (sinHalf <= 0.001) return null;
  const midX = (x1 + x3) / 2;
  const midY = (y1 + y3) / 2;
  const bLen = Math.hypot(midX - x2, midY - y2);
  return { bx: x2 + ((midX - x2) / bLen) * (width / sinHalf), by: y2 + ((midY - y2) / bLen) * (width / sinHalf) };
}

/* ───────────────────────── star travel ───────────────────────── */

/**
 * The star's polyline: ring button → bars → ring button. The bars stop short of the rim, so
 * without the two ring anchors a chained slide teleports at each junction.
 */
function pointOnSegment(seg: SlideSegment, t: number, L: Layout): Pt {
  const chain = barChain(seg, L);
  const start = buttonPos(seg.startPos, L);
  const end = buttonPos(seg.endPos, L);
  if (chain && chain.length >= 2) {
    const n = chain.length + 2;
    const idx = Math.max(0, Math.min(n - 1, t * (n - 1)));
    const base = Math.min(n - 2, Math.floor(idx));
    const frac = idx - base;
    const at = (i: number): Pt => (i === 0 ? start : i === n - 1 ? end : chain[i - 1]);
    const p0 = at(base);
    const p1 = at(base + 1);
    return { x: p0.x + (p1.x - p0.x) * frac, y: p0.y + (p1.y - p0.y) * frac };
  }
  return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
}

function buildArcLut(path: (t: number) => Pt, samples = 64): SlideArcLutPoint[] {
  const lut: SlideArcLutPoint[] = new Array(samples + 1);
  const p0 = path(0);
  const p1 = path(1 / samples);
  lut[0] = { x: p0.x, y: p0.y, angle: Math.atan2(p1.y - p0.y, p1.x - p0.x), s: 0 };
  let prev = p0;
  let acc = 0;
  for (let i = 1; i <= samples; i++) {
    const cur = i === 1 ? p1 : path(i / samples);
    acc += Math.hypot(cur.x - prev.x, cur.y - prev.y);
    lut[i] = { x: cur.x, y: cur.y, angle: Math.atan2(cur.y - prev.y, cur.x - prev.x), s: acc };
    prev = cur;
  }
  return lut;
}

function segmentLut(seg: SlideSegment, L: Layout): readonly SlideArcLutPoint[] {
  const cached = cachedGeometry(luts, seg, L);
  if (cached) return cached;
  const lut = buildArcLut((t) => pointOnSegment(seg, t, L));
  luts.set(seg, { layout: { ...L }, value: lut });
  return lut;
}

function sampleArcLut(lut: readonly SlideArcLutPoint[], s: number): Bar {
  if (s <= 0) return { x: lut[0].x, y: lut[0].y, angle: lut[0].angle };
  const last = lut[lut.length - 1];
  if (s >= last.s) return { x: last.x, y: last.y, angle: last.angle };
  let lo = 0;
  let hi = lut.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (lut[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = lut[lo];
  const b = lut[hi];
  const span = b.s - a.s;
  const u = span > 0 ? (s - a.s) / span : 0;
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, angle: b.angle };
}

/** Arc length of each segment, for splitting one progress value across a chained path. */
export function segmentLengths(segs: SlideSegment[], L: Layout): number[] {
  return segs.map((s) => {
    const lut = segmentLut(s, L);
    return lut[lut.length - 1].s;
  });
}

/** Per-segment progress (0 before it starts, 1 once passed) for a whole-path progress. */
export function splitProgress(progress: number, segs: SlideSegment[], L: Layout): number[] {
  const lens = segmentLengths(segs, L);
  const total = lens.reduce((a, b) => a + b, 0);
  if (total <= 0) return segs.map(() => progress);
  let target = Math.max(0, Math.min(1, progress)) * total;
  return lens.map((len) => {
    if (len <= 0) return 1;
    const p = Math.max(0, Math.min(1, target / len));
    target -= len;
    return p;
  });
}

/** Star head position along the whole path. */
export function pointAlongPath(progress: number, segs: SlideSegment[], L: Layout): Pt {
  if (!segs.length) return { x: L.cx, y: L.cy };
  const luts = segs.map((s) => segmentLut(s, L));
  const lens = luts.map((l) => l[l.length - 1].s);
  const total = lens.reduce((a, b) => a + b, 0);
  if (total === 0) return buttonPos(segs[0].startPos, L);
  const target = Math.max(0, Math.min(1, progress)) * total;
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    if (acc + lens[i] >= target) return sampleArcLut(luts[i], target - acc);
    acc += lens[i];
  }
  return buttonPos(segs[segs.length - 1].endPos, L);
}

/** Star head facing: bisector-interpolated along [start button, …bars, end button]. */
export function tangentAlongPath(progress: number, segs: SlideSegment[], L: Layout): number {
  let total = 0;
  const zs: number[] = [];
  const angles: number[] = [];
  for (const seg of segs) {
    const chain = barChain(seg, L);
    if (!chain?.length) continue;
    const start = buttonPos(seg.startPos, L);
    const end = buttonPos(seg.endPos, L);
    const last = chain.length - 1;
    const poly: Bar[] = [
      { x: start.x, y: start.y, angle: chain[0].angle },
      ...chain,
      { x: end.x, y: end.y, angle: chain[last].angle },
    ];
    let prev: Pt | null = null;
    for (const p of poly) {
      if (prev) total += Math.hypot(p.x - prev.x, p.y - prev.y);
      zs.push(total);
      angles.push(p.angle);
      prev = p;
    }
  }
  if (!angles.length) return 0;
  if (angles.length === 1) return angles[0];
  const target = Math.max(0, Math.min(1, progress)) * total;
  for (let i = 0; i < zs.length - 1; i++) {
    if (zs[i] <= target && target <= zs[i + 1]) {
      const span = zs[i + 1] - zs[i];
      return lerpAngle(angles[i], angles[i + 1], span > 0 ? (target - zs[i]) / span : 0);
    }
  }
  return angles[angles.length - 1];
}

/**
 * WIFI has its own chevron rendering upstream; the app approximates it with the three straight rays
 * it visually resolves into. Always valid: a wifi slide is always across the disc (rel 5),
 * so each ray lands on a legal `-` shape.
 */
export function wifiRays(seg: SlideSegment): SlideSegment[] {
  const shift = (b: number, d: number) => ((((b - 1 + d) % 8) + 8) % 8 + 1) as ButtonPosition;
  return [-1, 0, 1].map((d) => ({
    type: '-' as const,
    startPos: seg.startPos,
    endPos: shift(seg.endPos, d),
  }));
}

export function isWifi(seg: SlideSegment): boolean {
  return seg.type === 'w';
}

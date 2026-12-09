/**
 * maimai's touch panel: 33 sensor pads — A1-A8, B1-B8, C, D1-D8, E1-E8.
 *
 * The pads are discrete polygons with real gaps between them, exactly like the cabinet: a touch
 * that lands between two pads registers as nothing. Modelling them as a space-filling partition
 * would be more forgiving than the arcade, which is the opposite of the point.
 *
 * Geometry is the physical panel's, in fractions of the judge-ring radius. The numbers were taken
 * from the constants published in elpwc/maiweb's area table and cross-checked two ways: against the
 * Lxns engine's `TOUCH_SENSOR_RADII` (which gives each pad's centre — A/D .854, B .479, E .625) and
 * against the arcade sensor artwork the engine ships for its "sensor" judgment line, whose outlines
 * measure B ≈ .31-.59 and E ≈ .49-.79 once scaled to the same ring. All three agree.
 */
import { type Layout, buttonAngle } from './slide';
import type { TouchPosition } from '../../../../../../packages/maimai-chart-engine/src/types';

export type Area = TouchPosition;

/**
 * Charts address the centre as `C1` / `C2`; the screen models the centre as one disc. Both spellings
 * are the same pad, so every comparison goes through here.
 */
export function padOf(area: Area): Area {
  return area === 'C1' || area === 'C2' ? ('C' as Area) : area;
}

/* Radii, as fractions of the judge-ring radius. */
const PANEL = 1 / 0.9;        // screen edge, where A and D stop
const AR1 = 0.735294, AR2 = 0.676470;
const BR1 = 10.1 / 17, BR2 = 8 / 17, BR3 = 6.7 / 17, BR4 = 5.3 / 17;
const ER1 = 13.5 / 17, ER2 = 11.3 / 17, ER3 = 8.4 / 17;
/** The centre pad reaches the inner corner of the B pads. */
export const C_R = BR4;

/** Pad outlines as [radius, angle offset from the pad's own axis in π units]. */
type Template = readonly (readonly [number, number])[];

const A_PAD: Template = [
  [PANEL, -0.075], [PANEL, 0], [PANEL, 0.075],
  [AR1, 0.075], [AR2, 0.03], [AR2, -0.03], [AR1, -0.075],
];
const B_PAD: Template = [
  [BR1, -0.061], [BR1, 0.061], [BR2, 0.115], [BR3, 0.115],
  [BR4, 0], [BR3, -0.115], [BR2, -0.115],
];
const D_PAD: Template = [
  [PANEL, -0.05], [PANEL, 0], [PANEL, 0.05], [ER1, 0.05], [ER1, 0], [ER1, -0.05],
];
/** E is the diamond that sits between two B pads. */
const E_PAD: Template = [[ER1, 0], [ER2, 0.073], [ER3, 0], [ER2, -0.073]];

export interface Pad { area: Area; poly: number[] }

/** A/B sit on the button spokes; D/E sit on the boundaries halfway between them. */
function axis(area: Area): number {
  const n = parseInt(area[1], 10);
  const a = buttonAngle(n);
  return area[0] === 'D' || area[0] === 'E' ? a - Math.PI / 8 : a;
}

function build(template: Template, area: Area, L: Layout): Pad {
  const base = axis(area);
  const poly: number[] = [];
  for (const [r, off] of template) {
    const t = base + off * Math.PI;
    poly.push(L.cx + Math.cos(t) * r * L.radius, L.cy + Math.sin(t) * r * L.radius);
  }
  return { area, poly };
}

let cache: { key: string; pads: Pad[] } | null = null;

/** Every pad outline in canvas coordinates, cached per layout. C has no polygon — it is a disc. */
export function pads(L: Layout): Pad[] {
  const key = `${L.cx}|${L.cy}|${L.radius}`;
  if (cache?.key === key) return cache.pads;
  const list: Pad[] = [];
  for (let n = 1; n <= 8; n++) {
    list.push(build(A_PAD, `A${n}` as Area, L));
    list.push(build(B_PAD, `B${n}` as Area, L));
    list.push(build(D_PAD, `D${n}` as Area, L));
    list.push(build(E_PAD, `E${n}` as Area, L));
  }
  cache = { key, pads: list };
  return list;
}

function inside(poly: number[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * Which sensor a point lands on, or null for the gaps between pads — the arcade ignores those too.
 * Only the four pads whose axes bracket the point can contain it, so this stays cheap.
 */
export function areaAt(x: number, y: number, L: Layout): Area | null {
  const dx = x - L.cx;
  const dy = y - L.cy;
  const r = Math.hypot(dx, dy) / L.radius;
  if (r <= C_R) return 'C';
  if (r > PANEL) return null;

  /* nearest spoke and nearest boundary, as 1-8 indices */
  const turn = (Math.atan2(dy, dx) / Math.PI + 5 / 8) * 4;   // buttonAngle inverted
  const spoke = ((Math.round(turn) - 1) % 8 + 8) % 8 + 1;
  const boundary = ((Math.round(turn + 0.5) - 1) % 8 + 8) % 8 + 1;

  const all = pads(L);
  const at = (area: Area) => all[(parseInt(area[1], 10) - 1) * 4 + 'ABDE'.indexOf(area[0])];
  for (const area of [`B${spoke}`, `A${spoke}`, `E${boundary}`, `D${boundary}`] as Area[]) {
    const pad = at(area);
    if (pad && inside(pad.poly, x, y)) return area;
  }
  return null;
}

/** Sensor centres, matching where the engine draws a touch note. */
const CENTRE: Record<string, number> = { A: 0.854, B: 0.479, C: 0, D: 0.854, E: 0.625 };

export function areaCenter(area: Area, L: Layout): { x: number; y: number } {
  if (area[0] === 'C') return { x: L.cx, y: L.cy };
  const d = L.radius * CENTRE[area[0]];
  const a = axis(area);
  return { x: L.cx + Math.cos(a) * d, y: L.cy + Math.sin(a) * d };
}

/** Nearest outer button to a point — the outer ring doubles as the eight buttons. */
export function buttonAt(x: number, y: number, L: Layout): number {
  const a = Math.atan2(y - L.cy, x - L.cx);
  const b = Math.round(4 * (a / Math.PI + 5 / 8));
  return ((b - 1) % 8 + 8) % 8 + 1;
}

/** True when a point is far enough out to count as pressing a button rather than a touch sensor. */
export function isOuter(x: number, y: number, L: Layout): boolean {
  return Math.hypot(x - L.cx, y - L.cy) >= L.radius * 0.72;
}

/**
 * Ordered sensors a path crosses, consecutive duplicates removed — the sequence a slide has to be
 * traced through. Gaps simply contribute nothing, so sample densely enough not to skip a pad.
 */
export function areaSequence(points: { x: number; y: number }[], L: Layout): Area[] {
  const seq: Area[] = [];
  for (const p of points) {
    const a = areaAt(p.x, p.y, L);
    if (a && a !== seq[seq.length - 1]) seq.push(a);
  }
  return seq;
}

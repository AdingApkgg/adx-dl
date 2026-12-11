/**
 * Each touch groups, adapted from AdingApkgg/wm
 * c2ed50ac64ffde31179e2980847643044d5b4148, packages/gameplay/src/touch-groups.ts (MIT).
 * A head group credits its remaining members once strictly more than half are hit. Body groups
 * track the touch-holds still in play and carry unheld bodies while a strict majority is held.
 */
import { type Area, padOf } from './areas';
import { EACH_EPS, type Playable } from './play';
import type { Judgment } from './types';

/** Adjacent sensors on the panel, wrapping clockwise through pads 1..8. */
const TOUCH_GROUPS: Record<string, Area[]> = (() => {
  const pad = (i: number) => ((i - 1) % 8 + 8) % 8 + 1;
  const pads = (kinds: string[], i: number) => kinds.map((kind) => `${kind}${pad(i)}` as Area);
  const g: Record<string, Area[]> = {};
  for (let i = 1; i <= 8; i++) {
    g[`A${i}`] = pads(['D'], i).concat(pads(['D'], i + 1), pads(['E'], i), pads(['E'], i + 1), pads(['B'], i));
    g[`D${i}`] = pads(['A'], i).concat(pads(['A'], i - 1), pads(['E'], i));
    g[`E${i}`] = pads(['D'], i).concat(pads(['A'], i), pads(['A'], i - 1), pads(['B'], i), pads(['B'], i - 1));
    g[`B${i}`] = pads(['E'], i).concat(pads(['E'], i + 1), pads(['B'], i - 1), pads(['B'], i + 1), pads(['A'], i), ['C' as Area]);
  }
  g.C = Array.from({ length: 8 }, (_, k) => `B${k + 1}` as Area);
  return g;
})();

/** A judgment with the timing reported to hooks. */
export interface Credited { judgment: Judgment; early: boolean; absDelta: number }

export class TouchGroup {
  private hits = 0;
  private crossing: Credited | null = null;
  constructor(readonly members: number) {}

  get percent(): number { return this.members > 0 ? this.hits / this.members : 0; }
  get inherited(): Credited | null { return this.percent > 0.5 ? this.crossing : null; }

  /** Preserve the hit that crosses half. Misses never register as hits. */
  register(judgment: Judgment, early: boolean, absDelta: number) {
    if (judgment === 'miss') return;
    if (this.percent <= 0.5) this.crossing = { judgment, early, absDelta };
    this.hits++;
  }
}

export class TouchHoldGroup {
  private readonly inPlay: Set<Playable>;
  private readonly triggered = new Set<Playable>();
  constructor(members: Playable[]) { this.inPlay = new Set(members); }

  get members(): number { return this.inPlay.size; }
  get percent(): number { return this.inPlay.size > 0 ? this.triggered.size / this.inPlay.size : 0; }
  get carried(): boolean { return this.percent > 0.5; }

  trigger(n: Playable) { if (this.inPlay.has(n)) this.triggered.add(n); }
  untrigger(n: Playable) { this.triggered.delete(n); }
  /** Missed heads stay in the vote until their tail settles. */
  exit(n: Playable) { this.inPlay.delete(n); this.triggered.delete(n); }
}

export interface TouchGroups {
  headOf: Map<Playable, TouchGroup>;
  bodyOf: Map<Playable, TouchHoldGroup>;
}

/** Connected components use only sensors occupied by this instant's members. */
function allocate<T>(members: Playable[], into: Map<Playable, T>, make: (found: Playable[]) => T) {
  const left = new Set<Area>(members.map((n) => padOf(n.area!)));
  while (left.size) {
    const queue = [left.values().next().value as Area];
    const sensors: Area[] = [];
    while (queue.length) {
      const here = queue.pop() as Area;
      if (!left.delete(here)) continue;
      sensors.push(here);
      for (const next of TOUCH_GROUPS[here]) if (left.has(next)) queue.push(next);
    }
    const found = members.filter((n) => sensors.includes(padOf(n.area!)));
    const group = make(found);
    for (const n of found) into.set(n, group);
  }
}

/**
 * Each instants are anchored to their first note within 2 ms. Two distinct source notes are needed,
 * excluding slide tracks. Head and body components are allocated separately, in stable time order.
 */
export function touchGroups(notes: Playable[]): TouchGroups {
  const headOf = new Map<Playable, TouchGroup>();
  const bodyOf = new Map<Playable, TouchHoldGroup>();
  const order = notes.map((_, k) => k).sort((p, q) => notes[p]!.time - notes[q]!.time || p - q);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j < order.length && notes[order[j]!]!.time - notes[order[i]!]!.time <= EACH_EPS) j++;
    const instant = order.slice(i, j).map((k) => notes[k]!);
    const own = new Set(instant.filter((n) => n.kind !== 'slide').map((n) => n.src));
    if (own.size >= 2) {
      const heads = instant.filter((n) => (n.kind === 'touch' || n.kind === 'touch-hold') && n.area);
      allocate(heads, headOf, (found) => new TouchGroup(found.length));
      allocate(heads.filter((n) => n.kind === 'touch-hold'), bodyOf, (found) => new TouchHoldGroup(found));
    }
    i = j;
  }
  return { headOf, bodyOf };
}

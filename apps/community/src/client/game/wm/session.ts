/**
 * The judge: everything that turns presses into grades, combos and achievement.
 *
 * Judgment parity adapted from AdingApkgg/wm c2ed50ac64ffde31179e2980847643044d5b4148,
 * packages/gameplay/src/session.ts (MIT). Community rate, EX, demo and segment APIs are retained.
 *
 * The session owns no DOM, no audio and no renderer. It is fed a clock, a layout and the live input
 * state, and reports through hooks — so the same code runs under the app's canvas renderer and under
 * a bare test harness.
 */
import { type Area, areaSequence, padOf } from './areas';
import type { Playable } from './play';
import { type Layout, isWifi, pointAlongPath, wifiRays } from './slide';
import { DX, NW, PT, SLIDE_WIN, TOUCH_EARLY, WIN, WIN_TOUCH, breakExtra, downgrade, grade, gradeTouch } from './scoring';
import { type TouchGroup, type TouchGroups, type TouchHoldGroup, touchGroups } from './touch-groups';
import type { ClearType, Judgment } from './types';
import { TimingStatistics } from './timing-stats';

/** How many sensors ahead of the trace a press may land — a fast drag skips a frame or two. */
const TRACE_LOOKAHEAD = 3;
/** Song-clock dips up to this size retain the current body origin, as in upstream c2ed50a. */
const REWIND_SEC = 0.25;

/** Live input, as far as the judge cares. */
export interface InputState {
  isHeld(button: number): boolean;
  isAreaHeld(area: Area): boolean;
}

/** Sounds a judged press may want; the app maps them to the bank. */
export type HitSound = 'tap' | 'break' | 'hold' | 'slide' | 'touch';

export interface JudgeHooks {
  onJudgment?(note: Playable, judgment: Judgment, early: boolean, absDelta: number): void;
  onCombo?(combo: number): void;
  /** Drop the note from the field; `starHeadOnly` keeps its track running. */
  onConsume?(note: Playable, starHeadOnly: boolean): void;
  /** A hold the player is holding right now — drives the engine's glow. */
  onHeldChange?(note: Playable, held: boolean): void;
  onSound?(sound: HitSound): void;
}

interface ActiveNote {
  n: Playable;
  judged: boolean;
  judgment?: Judgment;
  /** hold / touch-hold: head grade, held back until the tail decides the final one */
  head?: Judgment;
  headEarly?: boolean;
  held?: number;
  bodyFrom?: number;
  bodyAt?: number;
  rewound?: boolean;
  group?: TouchGroup;
  bodyGroup?: TouchHoldGroup;
  /** slide track: the sensors to trace, and how far the trace has got */
  seq?: Area[];
  /** layout radius the sequence was derived at — a resize invalidates it */
  seqRadius?: number;
  trackIdx?: number;
}

export interface SessionOptions {
  layout(): Layout;
  input: InputState;
  hooks?: JudgeHooks;
  /** Practice modifier; ranked keeps the existing raw timing grades. */
  useEx?: boolean;
  /** Source seconds per wall second; judgment windows are in real elapsed time. */
  playbackRate?: number;
}

export class JudgeSession {
  /**
   * Judgment tuning B: the instant everything is judged against moves later by this much, while the
   * notes keep their drawn position. Positive values therefore cancel a habit of hitting late — a
   * hit 30 ms behind the note reads as on time once the shift is 30 ms.
   */
  lateSec = 0;
  private active: ActiveNote[] = [];
  private nextIdx = 0;

  private combo = 0;
  private maxCombo = 0;
  private ach = 0;
  private brkEx = 0;
  private dxSc = 0;
  private readonly maxBrk: number;
  private readonly totalW: number;
  private readonly basePt: number;
  private readonly maxDx: number;

  readonly counts: Record<Judgment, number> = { critical: 0, perfect: 0, great: 0, good: 0, miss: 0 };
  /** Real input/completion observations only; heads are sampled before body grading can lose them. */
  readonly timing = new TimingStatistics();

  constructor(
    private readonly notes: Playable[],
    readonly options: SessionOptions,
    /** Seconds a note spends approaching, so spawn happens early enough to judge. */
    readonly approach: number,
  ) {
    this.maxBrk = notes.filter((n) => n.isBreak).length;
    this.totalW = notes.reduce((a, n) => a + (n.isBreak ? NW.break : weightOf(n)), 0);
    this.basePt = this.totalW > 0 ? 100 / this.totalW : 0;
    this.maxDx = notes.length * 3;
    this.groups = touchGroups(notes);
  }

  private readonly groups: TouchGroups;

  private get hooks(): JudgeHooks { return this.options.hooks ?? {}; }
  private get layout(): Layout { return this.options.layout(); }
  private get rate(): number { return this.options.playbackRate ?? 1; }

  get dxScore(): number { return this.dxSc; }
  get dxMax(): number { return this.maxDx; }
  get currentCombo(): number { return this.combo; }
  get bestCombo(): number { return this.maxCombo; }
  get noteCount(): number { return this.notes.length; }

  /** Chart order accessor, for tests and debug tooling. */
  noteAt(i: number): Playable | undefined { return this.notes[i]; }

  /** The sensors a spawned slide has to be traced through, in order. */
  traceAreas(i: number): Area[] {
    const a = this.active.find((x) => x.n === this.notes[i]);
    return a ? this.seqFor(a) : [];
  }

  /** Everything spawned and judged — the run is over. */
  get settled(): boolean {
    return this.nextIdx >= this.notes.length && this.active.length === 0;
  }

  achievement(): number {
    return this.ach + (this.maxBrk > 0 ? this.brkEx / this.maxBrk : 0);
  }

  clearType(): ClearType {
    const a = this.achievement();
    const total = Object.values(this.counts).reduce((s, v) => s + v, 0);
    if (a < 80 || total < this.notes.length) return 'FAILED';
    if (this.counts.miss) return 'CLEAR';
    if (this.counts.good) return 'FC';
    if (this.counts.great) return 'FC+';
    if (this.counts.perfect) return 'AP';
    return 'AP+';
  }

  /** Song time drives body integration; `dt` remains accepted for existing callers. */
  advance(t: number, _dt: number) {
    t -= this.lateSec;
    this.spawn(t);
    this.traceHeld(t);
    this.creditEach(t);
    this.updateHolds(t);
    this.checkMiss(t);
  }

  /** Timestamped synthetic actions use the same head, hold and trace graders as real input. */
  advanceDemo(t: number) {
    t -= this.lateSec;
    this.spawn(t);
    for (const a of this.active) {
      const n = a.n;
      if (a.judged || t < n.time) continue;
      if (n.kind === 'slide') {
        const seq = this.seqFor(a);
        const start = n.time + (n.slideDelay ?? 0);
        const duration = n.slideDur ?? 0;
        for (let i = a.trackIdx ?? 0; i < seq.length; i++) {
          const due = start + duration * (seq.length === 1 ? 1 : i / (seq.length - 1));
          if (due > t) break;
          this.traceTrack(a, seq, seq[i], due);
        }
      } else {
        if (!a.head) this.pressHead(a, 0);
        if (n.kind === 'hold' || n.kind === 'touch-hold') {
          // Integrate the elapsed held interval even if the browser skipped some animation frames.
          const duration = n.duration ?? 0;
          const heldUntil = Math.min(t, n.time + duration);
          this.measure(a, true, heldUntil);
          this.hooks.onHeldChange?.(n, heldUntil < n.time + duration);
          if (t >= n.time + duration) this.settleHold(a, duration);
        }
      }
    }
    this.checkMiss(t);
  }

  /** End a hard segment exactly at its boundary, counting any unfinished targets as misses. */
  finishSegment() {
    this.spawn(Infinity);
    for (const a of this.active) if (!a.judged) this.settle(a, 'miss', false, 0);
    this.active.length = 0;
  }

  pressButton(button: number, raw: number) {
    const t = raw - this.lateSec;
    let best: ActiveNote | null = null;
    for (const a of this.active) {
      const n = a.n;
      if (a.judged || n.button !== button) continue;
      if (n.kind !== 'tap' && n.kind !== 'hold' && n.kind !== 'slide-head') continue;
      if (n.kind === 'hold' && a.head) continue;
      const d = Math.abs(t - n.time) / this.rate;
      if (d > WIN.miss) continue;
      if (!best || n.time < best.n.time) best = a;
    }
    if (best) this.pressHead(best, (t - best.n.time) / this.rate, t);
  }

  pressArea(area: Area, raw: number) {
    const t = raw - this.lateSec;
    this.trace(area, t);

    const own = this.nextTouch(area, t);
    if (own) this.pressHead(own, (t - own.n.time) / this.rate, t);
  }

  /** Oldest nonexpired touch on this sensor, bounded by the asymmetric early window. */
  private nextTouch(area: Area, t: number): ActiveNote | null {
    let next: ActiveNote | null = null;
    for (const a of this.active) {
      const n = a.n;
      if (a.judged || !n.area || padOf(n.area) !== padOf(area)) continue;
      if (n.kind !== 'touch' && n.kind !== 'touch-hold') continue;
      if (n.kind === 'touch-hold' && a.head) continue;
      if (t > n.time + WIN_TOUCH.miss * this.rate) continue;
      if (!next || n.time < next.n.time) next = a;
    }
    return next && t >= next.n.time - TOUCH_EARLY * this.rate ? next : null;
  }

  private pressHead(a: ActiveNote, delta: number, at = a.n.time) {
    const n = a.n;
    const absDelta = Math.abs(delta);
    const timingGrade = n.area ? gradeTouch(delta) : grade(absDelta, WIN);
    // Boundary rounding can put a touch just past good. Only its clock may miss it.
    if (timingGrade === null || timingGrade === 'miss') return;
    const judgment = this.options.useEx && n.isEx ? 'critical' : timingGrade;
    this.hooks.onSound?.(soundFor(n));
    this.timing.record(n.kind, delta, judgment);
    if (n.area) this.hitTouch(a, judgment, delta < 0, absDelta, at);
    else if (n.kind === 'hold') {
      a.head = judgment;
      a.headEarly = delta < 0;
      a.bodyFrom = Math.max(n.time, at);
    } else this.settle(a, judgment, delta < 0, absDelta);
  }

  /** Credit is spent only when due, using the hit that crossed a strict majority. */
  private creditEach(t: number) {
    for (const a of this.active) {
      if (a.judged || a.head) continue;
      const n = a.n;
      if (n.kind !== 'touch' && n.kind !== 'touch-hold') continue;
      if (t < n.time || t > n.time + WIN_TOUCH.good * this.rate) continue;
      const credit = a.group?.inherited;
      if (!credit) continue;
      this.hooks.onSound?.('touch');
      this.hitTouch(a, credit.judgment, credit.early, credit.absDelta, t);
    }
  }

  private hitTouch(a: ActiveNote, j: Judgment, early: boolean, absDelta: number, at: number) {
    if (a.n.kind === 'touch-hold') {
      a.head = j;
      a.headEarly = early;
      a.bodyFrom = Math.max(a.n.time, at);
    } else this.settle(a, j, early, absDelta);
    a.group?.register(j, early, absDelta);
  }

  /** Missed heads still vote once settled, until their bodies end. */
  private carried(a: ActiveNote, held: boolean): boolean {
    const group = a.bodyGroup;
    if (!group) return held;
    if (held) group.trigger(a.n); else group.untrigger(a.n);
    return held || group.carried;
  }

  private spawn(t: number) {
    while (this.nextIdx < this.notes.length) {
      const n = this.notes[this.nextIdx];
      if (n.time - this.approach > t) break;
      const a: ActiveNote = { n, judged: false };
      if (n.kind === 'slide' && n.slideSegs?.length) a.trackIdx = 0;
      a.group = this.groups.headOf.get(n);
      if (n.kind === 'touch-hold') a.bodyGroup = this.groups.bodyOf.get(n);
      if (n.kind === 'hold' || n.kind === 'touch-hold') a.held = 0;
      this.active.push(a);
      this.nextIdx++;
    }
  }

  /**
   * The trace sequence, derived on demand rather than at spawn: the panel geometry is only known
   * once the canvas has a size, and a resize changes it. Cached per note until the radius moves.
   */
  private seqFor(a: ActiveNote): Area[] {
    const L = this.layout;
    if (L.radius <= 0) return [];
    if (a.seqRadius !== L.radius) {
      a.seq = this.trackSequence(a.n, L);
      a.seqRadius = L.radius;
    }
    return a.seq ?? [];
  }

  /** The sensors a slide has to be traced through, sampled off its own geometry. */
  private trackSequence(n: Playable, L: Layout): Area[] {
    if (!n.slideSegs?.length) return [];
    const segs = isWifi(n.slideSegs[0]) ? [wifiRays(n.slideSegs[0])[1]] : n.slideSegs;
    const pts: { x: number; y: number }[] = [];
    /* dense enough that a pad clipped by the path is not stepped over */
    for (let i = 0; i <= 160; i++) pts.push(pointAlongPath(i / 160, segs, L));
    return areaSequence(pts, L);
  }

  /** A sensor already held can advance any of the next three trace sensors. */
  private traceHeld(t: number) {
    for (const a of this.active) {
      const n = a.n;
      if (a.judged || n.kind !== 'slide' || t < n.time - WIN.miss * this.rate) continue;
      const seq = this.seqFor(a);
      const from = a.trackIdx ?? 0;
      const limit = Math.min(seq.length, from + TRACE_LOOKAHEAD);
      let idx = from;
      for (let i = from; i < limit; i++) {
        if (this.options.input.isAreaHeld(padOf(seq[i]))) idx = i + 1;
      }
      if (idx === from) continue;
      a.trackIdx = idx;
      if (idx >= seq.length) this.settleTrack(a, t);
    }
  }

  private trace(area: Area, t: number) {
    for (const a of this.active) {
      const n = a.n;
      if (a.judged || n.kind !== 'slide') continue;
      if (t < n.time - WIN.miss * this.rate) continue;
      this.traceTrack(a, this.seqFor(a), area, t);
    }
  }

  private traceTrack(a: ActiveNote, seq: readonly Area[], area: Area, t: number) {
    if (!seq.length) return;
    const idx = a.trackIdx ?? 0;
    const limit = Math.min(seq.length, idx + TRACE_LOOKAHEAD);
    for (let i = idx; i < limit; i++) if (padOf(seq[i]) === padOf(area)) { a.trackIdx = i + 1; break; }
    if ((a.trackIdx ?? 0) >= seq.length) this.settleTrack(a, t);
  }

  private updateHolds(t: number) {
    const input = this.options.input;
    const ended: ActiveNote[] = [];
    for (const a of this.active) {
      const n = a.n;
      if (a.judged || (n.kind !== 'hold' && n.kind !== 'touch-hold')) continue;
      const dur = n.duration ?? 0;
      const holding = n.kind === 'hold'
        ? input.isHeld(n.button)
        : !!n.area && input.isAreaHeld(padOf(n.area));
      const tail = n.time + dur;
      const on = !!a.head && a.bodyGroup && t >= n.time ? this.carried(a, holding) : holding;
      const inBody = !!a.head && on && t >= n.time && t <= tail;
      if (a.head) this.measure(a, on, t);
      this.hooks.onHeldChange?.(n, inBody);
      if (t >= tail) {
        if (a.bodyGroup) ended.push(a);
        else {
          this.hooks.onHeldChange?.(n, false);
          this.settleHold(a, tail - (a.bodyFrom ?? n.time));
        }
      }
    }
    // All bodies vote on the ending frame before any touch-hold exits its group.
    for (const a of ended) {
      this.hooks.onHeldChange?.(a.n, false);
      this.settleHold(a, a.n.time + (a.n.duration ?? 0) - (a.bodyFrom ?? a.n.time));
    }
  }

  /**
   * Integrate song-clock intervals from the head, charging release on the frame first seen up.
   * Upstream adds replayed time after a rewind, retaining previous credit. Small dips resume from
   * the dipped clock. The ending frame is measured in full, matching the released judge.
   */
  private measure(a: ActiveNote, on: boolean, t: number) {
    const from = a.bodyFrom ?? a.n.time;
    if (a.bodyAt !== undefined && t < a.bodyAt - REWIND_SEC) a.rewound = true;
    if (t <= from) return;
    if (a.bodyAt === undefined || a.rewound) { a.bodyAt = from; a.rewound = false; }
    else if (t < a.bodyAt) a.bodyAt = t;
    if (on) a.held = (a.held ?? 0) + t - a.bodyAt;
    a.bodyAt = t;
  }

  /**
   * The arcade grades a hold on its head *and* its release; this approximates that with the share of
   * the body actually held, which needs no release event and behaves the same in practice.
   */
  private settleHold(a: ActiveNote, dur: number) {
    const head = a.head ?? 'miss';
    if (head === 'miss') { this.settle(a, 'miss', false, 0); return; }
    const ratio = dur > 0 ? Math.min(1, (a.held ?? 0) / dur) : 1;
    const steps = ratio >= 0.95 ? 0 : ratio >= 0.67 ? 1 : ratio >= 0.33 ? 2 : 3;
    this.settle(a, downgrade(head, steps), !!a.headEarly, 0);
  }

  /**
   * A trace that has covered every sensor is a complete trace: only arriving early is free, so the
   * grade comes from how late the tail is. Tracing cannot overshoot the end, which is why arriving
   * before it is not penalised the way an early tap is.
   */
  private settleTrack(a: ActiveNote, t: number) {
    const n = a.n;
    const end = n.time + (n.slideDelay ?? 0) + (n.slideDur ?? 0);
    const delta = (t - end) / this.rate;
    const d = Math.max(0, delta);
    const timingGrade = grade(d, SLIDE_WIN);
    const judgment = this.options.useEx && n.isEx && timingGrade !== 'miss' ? 'critical' : timingGrade;
    // Preserve early tail timing for diagnostics; early-free grading remains unchanged.
    this.timing.record(n.kind, delta, judgment);
    this.hooks.onSound?.('slide');
    this.settle(a, judgment, t < end, d);
  }

  private checkMiss(t: number) {
    for (const a of this.active) {
      if (a.judged) continue;
      const n = a.n;
      switch (n.kind) {
        case 'tap':
        case 'slide-head':
          if (t > n.time + WIN.miss * this.rate) this.settle(a, 'miss', false, WIN.miss);
          break;
        case 'touch':
          if (t > n.time + WIN_TOUCH.miss * this.rate) this.settle(a, 'miss', false, 0);
          break;
        case 'hold':
          /* the head is lost, but the note only settles when its tail arrives */
          if (!a.head && t > n.time + WIN.miss * this.rate) a.head = 'miss';
          break;
        case 'touch-hold':
          if (!a.head && t > n.time + WIN_TOUCH.miss * this.rate) a.head = 'miss';
          break;
        case 'slide':
          if (t > n.time + (n.slideDelay ?? 0) + (n.slideDur ?? 0) + SLIDE_WIN.miss * this.rate) {
            this.settle(a, 'miss', false, 0);
          }
          break;
      }
    }
    this.active = this.active.filter((a) => !a.judged);
  }

  private settle(a: ActiveNote, j: Judgment, early: boolean, absD: number) {
    a.judged = true;
    a.judgment = j;
    const n = a.n;
    a.bodyGroup?.exit(n);

    /* the star head is the one thing that keeps running after its own judgment */
    this.hooks.onConsume?.(n, n.kind === 'slide-head');

    this.counts[j]++;
    const w = n.isBreak ? NW.break : weightOf(n);
    this.ach += (PT[j] ?? 0) * w * this.basePt;
    if (n.isBreak) this.brkEx += breakExtra(j, absD);
    this.dxSc += DX[j];
    if (j === 'miss') this.combo = 0;
    else { this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo); }
    this.hooks.onCombo?.(this.combo);
    this.hooks.onJudgment?.(n, j, early, absD);
  }
}

function weightOf(n: Playable): number {
  return NW[n.kind] ?? 1;
}

function soundFor(n: Playable): HitSound {
  if (n.isBreak) return 'break';
  if (n.kind === 'hold') return 'hold';
  if (n.kind === 'touch' || n.kind === 'touch-hold') return 'touch';
  return 'tap';
}

/** Grade weights re-exported for the UI's achievement readout. */
export { PT, DX };

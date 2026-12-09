import { DEFAULT_PLAY_CONTROLS, type PlayControlsOptions, RING_SIZE, normalizePlayControls } from '../play-controls';
import { type Area, C_R, areaAt, areaCenter, buttonAt, isOuter, padOf } from './areas';
import { GamepadPoller, type GamepadReader, readGamepads } from './gamepad';
import type { Layout } from './slide';

function keyButtons(map: PlayControlsOptions['keyboardMap']): Map<string, number> {
  const buttons = new Map<string, number>();
  for (const [index, code] of map.entries()) if (code !== null) buttons.set(code, index + 1);
  return buttons;
}

/** A key press stands in for a hand covering that spoke: the outer and inner sensor both. */
function spokeAreas(button: number): Area[] {
  return [`A${button}` as Area, `B${button}` as Area];
}

export type InputSource = 'keyboard' | 'pointer' | 'serial' | 'gamepad';

/** Immediate button feedback, independent of charts and the judging queues.
 * eventAt is diagnostic only: DOM event time (otherwise NaN), serial receipt or gamepad sample time. */
export interface ButtonPress { button: number; at: number; eventAt: number; source: InputSource }

/** Observational metadata only: receivedAt is local handler entry time, not a hardware scan time.
 * queuedAt is sampled after input processing, immediately before queuing the derived presses.
 * eventAt is the raw positive finite DOM timestamp (otherwise NaN), serial receipt or gamepad sample time. */
export interface PressTiming { source: InputSource; eventAt: number; receivedAt: number; queuedAt: number }

function domEventAt(timeStamp: number): number {
  return Number.isFinite(timeStamp) && timeStamp > 0 ? timeStamp : NaN;
}

/** A press with the timestamp it actually happened at — judging a press at frame time alone throws
 *  away up to a frame of accuracy, which is a lot next to a 16.7 ms window. */
export interface Press<T> { value: T; at: number; timing?: PressTiming }

export interface InputOptions {
  signal?: AbortSignal;
  active?: () => boolean;
  readGamepads?: GamepadReader;
}

export class InputManager {
  public captureLatency = false;
  /** Runs synchronously after queue/hold updates; feedback failures never interrupt input. */
  public onButtonPress: ((press: ButtonPress) => void) | null = null;
  /** Immediate logical pad holds, after queue/hold updates; feedback failures are isolated. */
  public onAreaChange: ((area: Area, held: boolean) => void) | null = null;
  private controls = DEFAULT_PLAY_CONTROLS;
  private keyMap = keyButtons(DEFAULT_PLAY_CONTROLS.keyboardMap);
  private keys = new Map<string, number>();
  private gamepads = new GamepadPoller();
  private gamepadHeld = 0;
  private active: () => boolean = () => false;
  private gamepadBrowser?: { getGamepads?: GamepadReader };
  /** live pointers → the sensor they are currently over */
  private pointers = new Map<number, Area | null>();
  /** Logical panel pads; the transport already merges the two physical center sensors. */
  private panelHeld = new Set<Area>();
  panelButtons = true;
  private buttonQueue: Press<number>[] = [];
  private areaQueue: Press<Area>[] = [];
  private canvas: HTMLCanvasElement | null = null;
  private listeners: AbortController | null = null;
  /**
   * Coarse pointers get a forgiving hit test. The cabinet's pad gaps are deliberate, but on a phone
   * they are a few pixels wide and every miss reads as an unfair drop.
   */
  coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  private layout: () => Layout = () => ({ cx: 0, cy: 0, radius: 1 });

  setLayout(getLayout: () => Layout) { this.layout = getLayout; return this; }

  setControls(options?: PlayControlsOptions): void {
    const next = normalizePlayControls(options);
    const nextKeyMap = keyButtons(next.keyboardEnabled ? next.keyboardMap : DEFAULT_PLAY_CONTROLS.keyboardMap);
    const keysChanged = nextKeyMap.size !== this.keyMap.size
      || [...nextKeyMap].some(([code, button]) => this.keyMap.get(code) !== button);
    const gamepadChanged = next.gamepadEnabled !== this.controls.gamepadEnabled
      || next.gamepadIndex !== this.controls.gamepadIndex
      || next.gamepadMap.some((button, index) => button !== this.controls.gamepadMap[index]);
    this.controls = next;
    this.keyMap = nextKeyMap;
    const changed = new Set<Area>();
    if (keysChanged) {
      for (const button of this.keys.values()) for (const area of spokeAreas(button)) changed.add(area);
      this.keys.clear();
    }
    if (gamepadChanged) {
      this.gamepads.reset();
      this.updateGamepadHolds(0);
    }
    for (const area of changed) this.notifyAreaChange(area);
  }

  /** Run once per gameplay frame, before flushing the queues. The browser exposes a sample, not edge times. */
  pollGamepads(now: number): void {
    const { gamepadEnabled, gamepadMap, gamepadIndex } = this.controls;
    if (!gamepadEnabled) return;
    if (!this.active()) {
      this.gamepads.reset();
      this.updateGamepadHolds(0);
      return;
    }
    const receivedAt = this.captureLatency ? performance.now() : undefined;
    const { pads } = readGamepads(this.gamepadBrowser);
    this.updateGamepadHolds(this.gamepads.poll(pads, gamepadMap, gamepadIndex), now, receivedAt);
  }

  private updateGamepadHolds(held: number, at?: number, receivedAt?: number): void {
    const changed = held ^ this.gamepadHeld;
    if (!changed) return;
    this.gamepadHeld = held;
    const timing = at !== undefined && receivedAt !== undefined
      ? { timing: { source: 'gamepad' as const, eventAt: at, receivedAt, queuedAt: performance.now() } } : {};
    for (let spoke = 0; spoke < RING_SIZE; spoke++) {
      const bit = 1 << spoke;
      if (at === undefined || !(changed & held & bit)) continue;
      const button = spoke + 1;
      this.buttonQueue.push({ value: button, at, ...timing });
      for (const area of spokeAreas(button)) this.areaQueue.push({ value: area, at, ...timing });
    }
    for (let spoke = 0; spoke < RING_SIZE; spoke++) {
      const bit = 1 << spoke;
      if (!(changed & bit)) continue;
      const button = spoke + 1;
      if (at !== undefined && (held & bit)) this.notifyButtonPress(button, at, 'gamepad', at);
      for (const area of spokeAreas(button)) this.notifyAreaChange(area);
    }
  }

  init(canvas: HTMLCanvasElement, getLayout: () => Layout, options?: InputOptions): void {
    const doc = canvas.ownerDocument;
    const view = doc.defaultView;
    if (!view || options?.signal?.aborted) return;
    this.listeners?.abort();
    const listeners = new AbortController();
    const eventOptions = { signal: listeners.signal };
    this.listeners = listeners;
    this.canvas = canvas;
    this.setLayout(getLayout);
    const active = () => !doc.hidden && (options?.active?.() ?? true);
    this.active = active;
    this.gamepadBrowser = options?.readGamepads ? { getGamepads: options.readGamepads } : view.navigator;

    const touchAction = canvas.style.touchAction;
    canvas.style.touchAction = 'none';
    const abort = () => listeners.abort();
    options?.signal?.addEventListener('abort', abort, { once: true });
    listeners.signal.addEventListener('abort', () => {
      options?.signal?.removeEventListener('abort', abort);
      if (canvas.style.touchAction === 'none') canvas.style.touchAction = touchAction;
      this.active = () => false;
      this.gamepadBrowser = undefined;
      this.clear();
      this.canvas = null;
      this.listeners = null;
    }, { once: true });

    const coarse = view.matchMedia?.('(pointer: coarse)');
    if (coarse) {
      this.coarsePointer = coarse.matches;
      coarse.addEventListener('change', (e) => { this.coarsePointer = e.matches; }, eventOptions);
    }
    view.addEventListener('blur', () => this.clear(), eventOptions);
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) this.clear(); }, eventOptions);
    const invalidateGamepad = (e: GamepadEvent) => {
      if (this.controls.gamepadEnabled) this.updateGamepadHolds(this.gamepads.disconnect(e.gamepad.index));
    };
    view.addEventListener('gamepadconnected', invalidateGamepad, eventOptions);
    view.addEventListener('gamepaddisconnected', invalidateGamepad, eventOptions);

    view.addEventListener('keydown', (e) => {
      if (!active() || e.defaultPrevented || e.isComposing ||
          e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || doc.designMode === 'on') return;
      // Leave focused controls usable even when their activation key is mapped to the ring.
      // The originating element can be inside a shadow DOM.
      for (const target of e.composedPath()) {
        if (target instanceof view.HTMLElement && (target.isContentEditable || target.matches(
          'input, textarea, select, button, a[href], summary, [role="textbox"], [role="button"], [role="link"]',
        ))) return;
      }
      const receivedAt = this.captureLatency ? performance.now() : undefined;
      const btn = this.keyMap.get(e.code);
      if (btn === undefined) return;
      e.preventDefault();
      if (e.repeat || this.keys.has(e.code)) return;
      this.keys.set(e.code, btn);
      const at = domEventAt(e.timeStamp) || performance.now();
      const timing = receivedAt !== undefined
        ? { timing: { source: 'keyboard' as const, eventAt: domEventAt(e.timeStamp), receivedAt, queuedAt: performance.now() } } : {};
      this.buttonQueue.push({ value: btn, at, ...timing });
      for (const a of spokeAreas(btn)) this.areaQueue.push({ value: a, at, ...timing });
      this.notifyButtonPress(btn, at, 'keyboard', e.timeStamp);
      if (this.onAreaChange) for (const area of spokeAreas(btn)) this.notifyAreaChange(area);
    }, eventOptions);
    view.addEventListener('keyup', (e) => {
      const btn = this.keys.get(e.code);
      if (btn === undefined) return;
      this.keys.delete(e.code);
      for (const area of spokeAreas(btn)) this.notifyAreaChange(area);
    }, eventOptions);

    const at = (e: PointerEvent): { area: Area | null; x: number; y: number } => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      return { area: this.areaFor(x, y), x, y };
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (!active()) return;
      const receivedAt = this.captureLatency ? performance.now() : undefined;
      e.preventDefault();
      /* synthetic pointers (tests, autoplay) have no capture target — not fatal */
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      const { area, x, y } = at(e);
      const when = e.timeStamp || performance.now();
      const previous = this.pointers.get(e.pointerId);
      this.pointers.set(e.pointerId, area);
      /* the outer ring doubles as the eight buttons; only a fresh press counts */
      const L = this.layout();
      const button = isOuter(x, y, L) ? buttonAt(x, y, L) : null;
      const timing = receivedAt !== undefined && (area || button !== null)
        ? { timing: { source: 'pointer' as const, eventAt: domEventAt(e.timeStamp), receivedAt, queuedAt: performance.now() } } : {};
      if (area) this.areaQueue.push({ value: area, at: when, ...timing });
      if (button !== null) {
        this.buttonQueue.push({ value: button, at: when, ...timing });
        this.notifyButtonPress(button, when, 'pointer', e.timeStamp);
      }
      if (previous && previous !== area) this.notifyAreaChange(previous);
      if (area) this.notifyAreaChange(area);
    }, eventOptions);

    /* dragging across sensors is how slides get traced — no button presses here */
    canvas.addEventListener('pointermove', (e) => {
      const receivedAt = this.captureLatency ? performance.now() : undefined;
      if (!active() || !this.pointers.has(e.pointerId)) return;
      const { area } = at(e);
      const previous = this.pointers.get(e.pointerId);
      if (area !== previous) {
        this.pointers.set(e.pointerId, area);
        if (area) {
          const when = e.timeStamp || performance.now();
          const timing = receivedAt !== undefined
            ? { timing: { source: 'pointer' as const, eventAt: domEventAt(e.timeStamp), receivedAt, queuedAt: performance.now() } } : {};
          this.areaQueue.push({ value: area, at: when, ...timing });
        }
        if (previous) this.notifyAreaChange(previous);
        if (area) this.notifyAreaChange(area);
      }
    }, eventOptions);

    const release = (e: PointerEvent) => {
      const previous = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (previous) this.notifyAreaChange(previous);
    };
    canvas.addEventListener('pointerup', release, eventOptions);
    canvas.addEventListener('pointercancel', release, eventOptions);
    canvas.addEventListener('pointerleave', release, eventOptions);
    canvas.addEventListener('lostpointercapture', release, eventOptions);
    /* a finger that lifts outside the field still ends the touch, even without capture */
    view.addEventListener('pointerup', release, eventOptions);
    view.addEventListener('pointercancel', release, eventOptions);
  }

  /** Drop queued presses and every live hold. Call on pause; blur, hiding and abort also clear. */
  clear(): void {
    const released = new Set(this.panelHeld);
    for (const button of this.keys.values()) for (const area of spokeAreas(button)) released.add(area);
    for (let spoke = 0; spoke < RING_SIZE; spoke++) {
      if (this.gamepadHeld & (1 << spoke)) for (const area of spokeAreas(spoke + 1)) released.add(area);
    }
    for (const area of this.pointers.values()) if (area) released.add(padOf(area));
    const pointerIds = [...this.pointers.keys()];
    this.keys.clear();
    this.gamepads.reset();
    this.gamepadHeld = 0;
    this.pointers.clear();
    this.panelHeld.clear();
    this.buttonQueue = [];
    this.areaQueue = [];
    for (const id of pointerIds) {
      try {
        if (this.canvas?.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
      } catch { /* a pointer may already have ended */ }
    }
    for (const area of released) this.notifyAreaChange(area);
  }

  /**
   * A finger on a small screen: land on the pad the touch was aimed at, not on the gap beside it.
   * Fine pointers keep the exact pad shapes, gaps included.
   */
  areaFor(x: number, y: number): Area | null {
    const L = this.layout();
    const area = areaAt(x, y, L);
    if (area || !this.coarsePointer) return area;
    const dx = x - L.cx, dy = y - L.cy;
    const r = Math.hypot(dx, dy) / L.radius;
    if (r <= C_R * 1.12) return 'C';
    if (r > 1.55) return null;                       // beyond the field's corners
    /* the four pads bracketing the angle are the only ones worth comparing */
    const turn = (Math.atan2(dy, dx) / Math.PI + 5 / 8) * 4;
    const spoke = ((Math.round(turn) - 1) % 8 + 8) % 8 + 1;
    const boundary = ((Math.round(turn + 0.5) - 1) % 8 + 8) % 8 + 1;
    let best: Area = `A${spoke}` as Area;
    let near = Infinity;
    for (const c of [`B${spoke}`, `A${spoke}`, `E${boundary}`, `D${boundary}`] as Area[]) {
      const p = areaCenter(c, L);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < near) { near = d; best = c; }
    }
    return best;
  }

  /** A logical sensor edge stamped on receipt in the same timebase as the frame clock. */
  panelDown(area: Area, at: number): void {
    const receivedAt = this.captureLatency ? performance.now() : undefined;
    const pad = padOf(area);
    if (this.panelHeld.has(pad)) return;
    this.panelHeld.add(pad);
    const timing = receivedAt !== undefined
      ? { timing: { source: 'serial' as const, eventAt: at, receivedAt, queuedAt: performance.now() } } : {};
    this.areaQueue.push({ value: pad, at, ...timing });
    if (this.panelButtons && pad[0] === 'A') {
      const button = Number(pad[1]);
      this.buttonQueue.push({ value: button, at, ...timing });
      this.notifyButtonPress(button, at, 'serial', at);
    }
    this.notifyAreaChange(pad);
  }

  panelUp(area: Area): void {
    const pad = padOf(area);
    if (this.panelHeld.delete(pad)) this.notifyAreaChange(pad);
  }

  private notifyAreaChange(area: Area) {
    if (!this.onAreaChange) return;
    const pad = padOf(area);
    try { this.onAreaChange(pad, this.isAreaHeld(pad)); } catch { /* feedback is best-effort */ }
  }

  private notifyButtonPress(button: number, at: number, source: InputSource, rawEventAt: number) {
    if (!this.onButtonPress) return;
    const eventAt = source === 'serial' || source === 'gamepad' ? rawEventAt : domEventAt(rawEventAt);
    try { this.onButtonPress({ button, at, eventAt, source }); } catch { /* feedback is best-effort */ }
  }

  /** Button presses since the last call, each with the time it happened. */
  flushButtons(): Press<number>[] {
    const out = this.buttonQueue;
    this.buttonQueue = [];
    return out;
  }

  /** Sensor touches since the last call, in order. */
  flushAreas(): Press<Area>[] {
    const out = this.areaQueue;
    this.areaQueue = [];
    return out;
  }

  isHeld(button: number): boolean {
    if (this.panelButtons && this.panelHeld.has(`A${button}` as Area)) return true;
    if (this.ringHeld(button)) return true;
    for (const area of this.pointers.values()) if (area === `A${button}`) return true;
    return false;
  }

  isAreaHeld(area: Area): boolean {
    const pad = padOf(area);
    if (this.panelHeld.has(pad)) return true;
    for (const held of this.pointers.values()) if (held && padOf(held) === pad) return true;
    if (pad[0] === 'A' || pad[0] === 'B') {
      return this.ringHeld(Number(pad[1]));
    }
    return false;
  }

  private ringHeld(button: number): boolean {
    if (button >= 1 && button <= RING_SIZE && (this.gamepadHeld & (1 << (button - 1)))) return true;
    for (const held of this.keys.values()) if (held === button) return true;
    return false;
  }
}

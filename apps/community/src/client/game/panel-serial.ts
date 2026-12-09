// Transport adapted from AdingApkgg/wm, apps/web/src/serial.ts (MIT; see wm/NOTICE.md).
import type { Area } from "./wm/areas";
import { HANDSHAKE, PanelParser } from "./wm/panel";

export interface PanelSnapshot {
  status: "off" | "connecting" | "on" | "error";
  error?: "open" | "lost" | "blocked";
  held: readonly Area[];
  frames: number;
  rateHz: number;
  label?: string;
}

// Web Serial is not part of lib.dom. Keep just the browser surface we use.
interface PanelPort extends EventTarget {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: typeof PORT_OPTIONS): Promise<void>;
  close(): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}

interface SerialApi {
  requestPort(): Promise<PanelPort>;
}

const PORT_OPTIONS = { baudRate: 115200, dataBits: 8, stopBits: 1, parity: "none" } as const;
const REPORT_MS = 100;

function browserSerial(): SerialApi | undefined {
  return typeof navigator === "undefined"
    ? undefined
    : (navigator as Navigator & { serial?: SerialApi }).serial;
}

export function panelAvailability(): "ready" | "insecure" | "unsupported" {
  if (typeof window === "undefined") return "unsupported";
  if (!window.isSecureContext) return "insecure";
  return typeof browserSerial()?.requestPort === "function" ? "ready" : "unsupported";
}

type SensorEdge = [area: Area, down: boolean, at: number];
type SensorListener = (...edge: SensorEdge) => void;

interface Connection {
  abort: AbortController;
  ready: Promise<void>;
  settle: () => void;
  held: Set<Area>;
  frames: number;
  lastFrames: number;
  label?: string;
  timer?: ReturnType<typeof setTimeout>;
}

function blank(status: PanelSnapshot["status"], frames = 0): PanelSnapshot {
  return { status, frames, rateHz: 0, held: [] };
}

function openError(error: unknown): "open" | "blocked" {
  return hasName(error, "SecurityError") ? "blocked" : "open";
}

function hasName(error: unknown, name: string): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === name;
}

function notify<T extends unknown[]>(listener: (...args: T) => void, ...args: T) {
  try {
    listener(...args);
  } catch (error) {
    // One consumer must not break input delivery or interrupt port cleanup.
    if (typeof reportError === "function") reportError(error);
    else console.error(error);
  }
}

async function handshake(stream: WritableStream<Uint8Array>, signal: AbortSignal) {
  const writer = stream.getWriter();
  const encoder = new TextEncoder();
  let stop = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopped = new Promise<void>((resolve) => { stop = resolve; });
  signal.addEventListener("abort", stop, { once: true });
  try {
    for (const command of HANDSHAKE) {
      if (signal.aborted) break;
      await Promise.race([writer.write(encoder.encode(command)), stopped]);
      if (signal.aborted) break;
      // Match the cabinet's upstream pacing, including after {STAT}.
      await Promise.race([new Promise<void>((resolve) => { timer = setTimeout(resolve, 12); }), stopped]);
    }
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    // The abort can itself depend on the pending write; don't hold the lock while it drains.
    if (signal.aborted) void writer.abort().catch(() => {});
    writer.releaseLock();
  }
}

export class PanelSerial {
  private snapshot = blank("off");
  private readonly listeners = new Set<() => void>();
  private readonly sensors = new Set<SensorListener>();
  private readonly edges: SensorEdge[] = [];
  private emitting = false;
  private active: Connection | undefined;
  // Only selected ports join this chain. A dismissed route must not wait for the native picker.
  private io = Promise.resolve();

  getSnapshot = (): PanelSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  subscribeSensor(listener: SensorListener): () => void {
    this.sensors.add(listener);
    return () => { this.sensors.delete(listener); };
  }

  connect(): Promise<void> {
    if (this.active) return this.active.ready;
    const serial = panelAvailability() === "ready" ? browserSerial() : undefined;
    if (!serial) {
      this.publish({ ...blank("error"), error: "blocked" });
      return Promise.resolve();
    }
    let settle = () => {};
    const ready = new Promise<void>((resolve) => { settle = resolve; });
    const connection: Connection = {
      abort: new AbortController(), ready, settle, held: new Set(), frames: 0, lastFrames: 0,
    };
    this.active = connection;
    this.publish(blank("connecting"));
    // No await before requestPort(): Web Serial needs the caller's user activation.
    if (this.active === connection) void this.pick(serial, connection);
    return ready;
  }

  disconnect(): Promise<void> {
    const io = this.io;
    if (this.active) this.finish(this.active);
    else if (this.snapshot.status !== "off") this.publish(blank("off", this.snapshot.frames));
    return io;
  }

  private async pick(serial: SerialApi, connection: Connection) {
    try {
      const port = await serial.requestPort();
      if (this.active !== connection) return;
      this.io = this.io.then(() => this.runPort(port, connection));
    } catch (error) {
      this.finish(connection, hasName(error, "NotFoundError") ? undefined : openError(error));
    }
  }

  private async runPort(port: PanelPort, connection: Connection) {
    if (this.active !== connection) return;
    const { signal } = connection.abort;
    const unplug = () => { this.finish(connection, "lost"); };
    let opened = false;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      port.addEventListener("disconnect", unplug, { signal });
      await port.open(PORT_OPTIONS);
      opened = true;
      if (signal.aborted) return;
      const writable = port.writable;
      if (!writable) throw new Error("Panel serial output is unavailable");
      await handshake(writable, signal);
      if (signal.aborted) return;
      const readable = port.readable;
      if (!readable) throw new Error("Panel serial input is unavailable");
      const info = port.getInfo?.();
      if (info?.usbVendorId !== undefined) {
        const hex = (value: number) => value.toString(16).padStart(4, "0");
        connection.label = `${hex(info.usbVendorId)}:${hex(info.usbProductId ?? 0)}`;
      }
      const input = readable.getReader();
      reader = input;
      signal.addEventListener("abort", () => { void input.cancel().catch(() => {}); }, { once: true });
      const on = blank("on");
      if (connection.label) on.label = connection.label;
      this.publish(on);
      connection.settle();
      const parser = new PanelParser();
      while (!signal.aborted) {
        const { value, done } = await input.read();
        const at = performance.now();
        if (signal.aborted || done) break;
        this.feed(connection, parser.push(value), at);
      }
      this.finish(connection, "lost");
    } catch (error) {
      this.finish(connection, reader ? "lost" : openError(error));
    } finally {
      reader?.releaseLock();
      if (opened) {
        try { await port.close(); } catch { /* Unplug may already have closed it. */ }
      }
    }
  }

  private feed(connection: Connection, frames: readonly Area[][], at: number) {
    for (const current of frames) {
      connection.frames++;
      const held = connection.held;
      for (const area of current) {
        if (held.has(area)) continue;
        held.add(area);
        this.emit([area, true, at]);
        if (this.active !== connection) return;
      }
      for (const area of held) {
        if (current.includes(area)) continue;
        held.delete(area);
        this.emit([area, false, at]);
        if (this.active !== connection) return;
      }
    }
    if (frames.length && connection.timer === undefined) this.reportLater(connection, at);
    // A player can attach or reset between chunks and needs current holds, not a metrics sample.
    const previous = this.snapshot.held;
    if (previous.length !== connection.held.size || previous.some((area) => !connection.held.has(area))) {
      this.publish({ ...this.snapshot, held: [...connection.held] });
    }
  }

  private reportLater(connection: Connection, since: number) {
    connection.timer = setTimeout(() => {
      connection.timer = undefined;
      if (this.active !== connection) return;
      const now = performance.now();
      const frames = connection.frames;
      const count = frames - connection.lastFrames;
      connection.lastFrames = frames;
      const rateHz = Math.round(count * 1000 / Math.max(1, now - since));
      this.publish({ ...this.snapshot, frames, rateHz });
      if (count && this.active === connection) this.reportLater(connection, now);
    }, REPORT_MS);
  }

  private finish(connection: Connection, error?: PanelSnapshot["error"]) {
    if (this.active !== connection) return;
    this.active = undefined;
    connection.abort.abort();
    clearTimeout(connection.timer);
    connection.settle();
    const next = blank(error ? "error" : "off", connection.frames);
    if (error) {
      next.error = error;
      if (connection.label) next.label = connection.label;
    }
    this.snapshot = next;
    const at = performance.now();
    const releases = Array.from(connection.held, (area): SensorEdge => [area, false, at]);
    connection.held.clear();
    if (releases.length) this.emit(...releases);
    if (this.snapshot === next) this.publish(next);
  }

  private emit(...edges: SensorEdge[]) {
    this.edges.push(...edges);
    // A listener may disconnect synchronously. Deliver the down to everyone before its release.
    if (this.emitting) return;
    this.emitting = true;
    for (const edge of this.edges) for (const listener of [...this.sensors]) notify(listener, ...edge);
    this.edges.length = 0;
    this.emitting = false;
  }

  private publish(snapshot: PanelSnapshot) {
    this.snapshot = snapshot;
    for (const listener of [...this.listeners]) notify(listener);
  }
}

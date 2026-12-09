import { afterEach, expect, mock, test } from "bun:test";
import { PanelSerial, panelAvailability } from "./panel-serial";
import type { Area } from "./wm/areas";

const globals = [
  [globalThis, "window"],
  [globalThis.navigator, "serial"],
] as const;
const originals = globals.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));
const panels = new Set<PanelSerial>();

afterEach(async () => {
  await Promise.all([...panels].map((panel) => panel.disconnect()));
  panels.clear();
  globals.forEach(([target, key], index) => {
    const original = originals[index];
    if (original) Object.defineProperty(target, key, original);
    else Reflect.deleteProperty(target, key);
  });
});

function setup(request?: () => Promise<FakePort>, secure = true) {
  const port = new FakePort();
  const requestPort = mock(request ?? (async () => port));
  const getPorts = mock(async () => [port]);
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { isSecureContext: secure },
  });
  Object.defineProperty(globalThis.navigator, "serial", {
    configurable: true,
    value: { requestPort, getPorts },
  });
  const panel = new PanelSerial();
  panels.add(panel);
  return { panel, port, requestPort, getPorts };
}

class FakePort extends EventTarget {
  readonly commands: string[] = [];
  private input!: ReadableStreamDefaultController<Uint8Array>;
  readonly readable = new ReadableStream<Uint8Array>({
    start: (source) => { this.input = source; },
  });
  readonly writable = new WritableStream<Uint8Array>({
    write: (chunk) => {
      this.commands.push(new TextDecoder().decode(chunk));
      return this.writeResult?.();
    },
  });
  writeResult?: () => Promise<void>;
  openResult?: () => Promise<void>;
  closeResult?: () => Promise<void>;
  open = mock(async (_options: unknown) => { await this.openResult?.(); });
  close = mock(async () => {
    if (this.readable.locked || this.writable.locked) throw new Error("stream is locked");
    await this.closeResult?.();
  });
  getInfo() { return { usbVendorId: 0x123, usbProductId: 0x4 }; }
  send(...bytes: number[]) { this.input.enqueue(Uint8Array.from(bytes)); }
  end() { this.input.close(); }
  fail() { this.input.error(new DOMException("cable lost", "NetworkError")); }
}

function frame(...slots: number[]): number[] {
  const bytes = [0x28, 0, 0, 0, 0, 0, 0, 0, 0x29];
  for (const slot of slots) bytes[1 + Math.floor(slot / 5)] |= 1 << (slot % 5);
  return bytes;
}

async function until(check: () => boolean) {
  const end = performance.now() + 1800;
  while (!check()) {
    if (performance.now() > end) throw new Error("timed out waiting for serial state");
    await Bun.sleep(5);
  }
}

function trackSensors(panel: PanelSerial) {
  const edges: [Area, boolean, number][] = [];
  const unsubscribe = panel.subscribeSensor((area, down, at) => edges.push([area, down, at]));
  return { edges, unsubscribe, states: () => edges.map(([area, down]) => [area, down]) };
}

test("constructor and snapshot work in SSR; availability distinguishes insecure and unsupported", () => {
  Reflect.deleteProperty(globalThis, "window");
  const panel = new PanelSerial();
  expect(panel.getSnapshot()).toEqual({ status: "off", frames: 0, rateHz: 0, held: [] });
  expect(panel.getSnapshot()).toBe(panel.getSnapshot());
  expect(panelAvailability()).toBe("unsupported");
  setup(undefined, false);
  expect(panelAvailability()).toBe("insecure");
  setup();
  expect(panelAvailability()).toBe("ready");
  Reflect.deleteProperty(globalThis.navigator, "serial");
  expect(panelAvailability()).toBe("unsupported");
});

test("only picks explicitly, then opens 115200 8N1 and writes the exact spaced handshake", async () => {
  const { panel, port, requestPort, getPorts } = setup();
  expect(requestPort).not.toHaveBeenCalled();
  const start = performance.now();
  const connecting = panel.connect();
  expect(requestPort).toHaveBeenCalledTimes(1); // Still in the user gesture.
  expect(panel.getSnapshot().status).toBe("connecting");
  await Promise.all([connecting, panel.connect()]);
  expect(requestPort).toHaveBeenCalledTimes(1);
  expect(getPorts).not.toHaveBeenCalled();
  expect(port.open).toHaveBeenCalledWith({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: "none" });
  expect(port.commands).toEqual([
    "{RSET}", "{HALT}",
    ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`ab", (sensor) => `{1${sensor}r2}`),
    "{STAT}",
  ]);
  expect(performance.now() - start).toBeGreaterThanOrEqual(360);
  expect(port.writable.locked).toBe(false);
  expect(panel.getSnapshot()).toMatchObject({ status: "on", label: "0123:0004" });
  await panel.disconnect();
  expect(port.close).toHaveBeenCalledTimes(1);
  expect(port.readable.locked).toBe(false);
  expect(panel.getSnapshot().status).toBe("off");
});

test("delivers timestamped sensor edges before throttled UI metrics; only one centre hold", async () => {
  const { panel, port } = setup();
  const { edges, states, unsubscribe } = trackSensors(panel);
  await panel.connect();
  const on = panel.getSnapshot();
  const notify = mock(() => {});
  const stop = panel.subscribe(notify);
  const before = performance.now();
  port.send(...frame(16), ...frame(16, 17), ...frame(17), ...frame(0, 17), ...frame(0));
  await Promise.resolve();
  expect(states()).toEqual([["C", true], ["A1", true], ["C", false]]);
  expect(edges[0][2]).toBeGreaterThanOrEqual(before);
  expect(edges[0][2]).toBeLessThanOrEqual(performance.now());
  expect(new Set(edges.map((edge) => edge[2])).size).toBe(1);
  expect(on.held).toEqual([]);
  expect(panel.getSnapshot()).toMatchObject({ frames: 0, rateHz: 0, held: ["A1"] });
  expect(notify).toHaveBeenCalledTimes(1);
  port.send(...frame(0), ...frame(0));
  await Promise.resolve();
  expect(notify).toHaveBeenCalledTimes(1); // Identical holds don't redraw for every frame.
  port.send(...frame());
  await Promise.resolve();
  expect(panel.getSnapshot()).toMatchObject({ frames: 0, rateHz: 0, held: [] });
  expect(notify).toHaveBeenCalledTimes(2);
  port.send(...frame(0));
  await until(() => panel.getSnapshot().frames === 9);
  expect(panel.getSnapshot().held).toEqual(["A1"]);
  expect(panel.getSnapshot().rateHz).toBeGreaterThan(0);
  expect(notify).toHaveBeenCalledTimes(4);
  await until(() => panel.getSnapshot().rateHz === 0);
  await panel.disconnect();
  expect(states().at(-1)).toEqual(["A1", false]);
  expect(panel.getSnapshot().held).toEqual([]);
  stop();
  unsubscribe();
});

test.each(["eof", "read error", "unplug event"])("%s releases holds, unlocks, closes and reports lost", async (cause) => {
  const { panel, port } = setup();
  const { states } = trackSensors(panel);
  await panel.connect();
  port.send(...frame(8, 17));
  await until(() => states().length === 2);
  if (cause === "eof") port.end();
  else if (cause === "read error") port.fail();
  else port.dispatchEvent(new Event("disconnect"));
  await until(() => port.close.mock.calls.length === 1);
  expect(states()).toEqual([["B1", true], ["C", true], ["B1", false], ["C", false]]);
  expect(panel.getSnapshot()).toMatchObject({ status: "error", error: "lost", held: [], frames: 1, rateHz: 0 });
  expect(port.readable.locked).toBe(false);
  expect(port.writable.locked).toBe(false);
});

test.each([
  ["NotFoundError", { status: "off" }],
  ["SecurityError", { status: "error", error: "blocked" }],
  ["AbortError", { status: "error", error: "open" }],
] as const)("classifies picker rejection %s", async (name, expected) => {
  const { panel } = setup(async () => { throw new DOMException(name, name); });
  await panel.connect();
  expect(panel.getSnapshot()).toEqual({ ...expected, held: [], frames: 0, rateHz: 0 });
});

test("ignores a picker resolved after disconnect, even when another connection is active", async () => {
  const stale = new FakePort();
  const next = new FakePort();
  const picker = Promise.withResolvers<FakePort>();
  const { panel, requestPort } = setup();
  requestPort.mockImplementationOnce(() => picker.promise).mockImplementationOnce(async () => next);
  const first = panel.connect();
  await panel.disconnect();
  await first;
  expect(panel.getSnapshot().status).toBe("off");
  await panel.connect();
  picker.resolve(stale);
  await Promise.resolve();
  expect(stale.open).not.toHaveBeenCalled();
  expect(stale.close).not.toHaveBeenCalled();
  expect(next.open).toHaveBeenCalledTimes(1);
  expect(panel.getSnapshot().status).toBe("on");
});

test("a restart opens only after a cancelled open and close have settled", async () => {
  const { panel, requestPort, port } = setup();
  const pendingOpen = Promise.withResolvers<void>();
  const pendingClose = Promise.withResolvers<void>();
  port.openResult = () => pendingOpen.promise;
  port.closeResult = () => pendingClose.promise;
  const next = new FakePort();
  const { states } = trackSensors(panel);
  requestPort.mockImplementationOnce(async () => port).mockImplementationOnce(async () => next);
  const first = panel.connect();
  await until(() => port.open.mock.calls.length === 1);
  const closing = panel.disconnect();
  const second = panel.connect();
  expect(requestPort).toHaveBeenCalledTimes(2);
  pendingOpen.resolve();
  await until(() => port.close.mock.calls.length === 1);
  expect(next.open).not.toHaveBeenCalled();
  expect(port.commands).toEqual([]);
  pendingClose.resolve();
  await Promise.all([first, closing, second]);
  expect(next.open).toHaveBeenCalledTimes(1);
  expect(states()).toEqual([]);
  expect(panel.getSnapshot().status).toBe("on");
});

test("cancels a stalled handshake, releasing the writer before closing with no sensor events", async () => {
  const { panel, port } = setup();
  const pendingWrite = Promise.withResolvers<void>();
  port.writeResult = () => pendingWrite.promise;
  const { states } = trackSensors(panel);
  const connecting = panel.connect();
  await until(() => port.commands.length === 1);
  port.send(...frame(0));
  await panel.disconnect();
  await connecting;
  expect(port.commands).toEqual(["{RSET}"]);
  expect(port.writable.locked).toBe(false);
  expect(port.close).toHaveBeenCalledTimes(1);
  expect(states()).toEqual([]);
  pendingWrite.resolve();
});

test("closing during an edge cannot deliver further downs from that frame or queued chunks", async () => {
  const { panel, port } = setup();
  const { states } = trackSensors(panel);
  panel.subscribeSensor((_area, down) => { if (down) void panel.disconnect(); });
  await panel.connect();
  port.send(...frame(0, 1), ...frame(8));
  port.send(...frame(9));
  await until(() => port.close.mock.calls.length === 1);
  expect(states()).toEqual([["A1", true], ["A1", false]]);
  expect(panel.getSnapshot().status).toBe("off");
});

test("failing to open or handshake leaves no locks; same instance can retry", async () => {
  const { panel, port, requestPort } = setup();
  const failedWrite = new FakePort();
  const next = new FakePort();
  port.openResult = async () => { throw new DOMException("busy", "NetworkError"); };
  failedWrite.writeResult = async () => { throw new DOMException("write failed", "NetworkError"); };
  requestPort.mockImplementationOnce(async () => port)
    .mockImplementationOnce(async () => failedWrite).mockImplementationOnce(async () => next);
  await panel.connect();
  expect(panel.getSnapshot()).toMatchObject({ status: "error", error: "open" });
  expect(port.close).not.toHaveBeenCalled();
  await panel.connect();
  expect(panel.getSnapshot()).toMatchObject({ status: "error", error: "open" });
  expect(failedWrite.writable.locked).toBe(false);
  await panel.connect();
  expect(failedWrite.close).toHaveBeenCalledTimes(1);
  expect(panel.getSnapshot()).toMatchObject({ status: "on", frames: 0, rateHz: 0, held: [] });
});

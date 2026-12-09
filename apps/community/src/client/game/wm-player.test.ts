import { expect, mock, spyOn, test } from "bun:test";
import { MainRenderer } from "@lxns-network/maimai-chart-engine";
import { Window } from "happy-dom";
import { DEFAULT_PLAY_SETTINGS } from "./play-storage";
import type { Area } from "./wm/areas";
import { JudgeSession } from "./wm/session";
import { createWmPlayer, type PlayLive, type PlayResult, type Player } from "./wm-player";

type Status = "off" | "connecting" | "on" | "error";

function fakePanel(status: Status, initiallyHeld: Area[] = []) {
  const sensors = new Set<(area: Area, down: boolean, at: number) => void>();
  const changes = new Set<() => void>();
  const held = new Set(initiallyHeld);
  const notify = () => { for (const listener of changes) listener(); };
  return {
    getSnapshot: () => ({ status, held: [...held] }),
    subscribe: (listener: () => void) => { changes.add(listener); return () => { changes.delete(listener); }; },
    subscribeSensor: (listener: (area: Area, down: boolean, at: number) => void) => {
      sensors.add(listener);
      return () => { sensors.delete(listener); };
    },
    edge(area: Area, down: boolean, at = 0) {
      if (down) held.add(area);
      else held.delete(area);
      for (const listener of sensors) listener(area, down, at);
      notify();
    },
    setStatus(value: Status) {
      status = value;
      if (value !== "on") held.clear(); // Simulate loss without any final edge callbacks.
      notify();
    },
    listenerCount: () => sensors.size + changes.size,
  };
}

type TestOptions = Pick<Parameters<typeof createWmPlayer>[0], "run" | "assets" | "inputOptions" | "appearance"> & { maidata?: string };

class FakeSource {
  playbackRate = { value: 1 };
  start = mock((_when: number, _offset: number, _duration?: number) => {});
  connect() {}
  disconnect() {}
  stop() {}
}

async function withPlayer(
  panel: ReturnType<typeof fakePanel>,
  verify: (run: {
    player: Player;
    frame(time: number, now?: number): void;
    onPause: ReturnType<typeof mock<() => void>>;
    onFinish: ReturnType<typeof mock<(result: PlayResult) => void>>;
    onLive: ReturnType<typeof mock<(live: PlayLive) => void>>;
    sources: FakeSource[];
    fetcher: ReturnType<typeof mock<() => Promise<Response>>>;
  }) => Promise<void>,
  panelButtons?: boolean,
  { maidata = "&title=Demo\n&inote_4=(120){4}1,,,E\n", ...options }: TestOptions = {},
) {
  const win = new Window();
  const canvas = win.document.createElement("canvas");
  const field = win.document.createElement("div");
  Object.defineProperty(field, "getBoundingClientRect", { value: () => ({ width: 360, height: 360 }) });
  field.append(canvas);
  Object.defineProperty(canvas, "getContext", { value: () => ({ setTransform() {} }) });
  Object.defineProperty(win.document, "hasFocus", { value: () => true });
  Object.defineProperty(win.document, "hidden", { value: false });
  let context: FakeContext;
  class FakeContext {
    currentTime = 10;
    state = "running";
    destination = {};
    sources: FakeSource[] = [];
    constructor() { context = this; }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
    createBufferSource() {
      const source = new FakeSource();
      this.sources.push(source);
      return source;
    }
    async decodeAudioData() { return { duration: 20 }; }
    async close() { this.state = "closed"; }
  }
  let pending: FrameRequestCallback | undefined;
  const fetcher = mock(async () => {
    if (options.assets) throw new Error("CSP does not allow fetch for local assets");
    return new Response(maidata);
  });
  const globals = {
    window: win, document: win.document, Image: win.Image,
    ResizeObserver: class { observe() {} disconnect() {} },
    AudioContext: FakeContext,
    requestAnimationFrame: (callback: FrameRequestCallback) => { pending = callback; return 1; },
    cancelAnimationFrame: () => { pending = undefined; },
    fetch: fetcher,
  };
  const previous = Object.entries(globals).map(([name]) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const render = spyOn(MainRenderer.prototype, "renderFrame").mockImplementation(() => {});
  const onPause = mock(() => {});
  const onLive = mock((_live: PlayLive) => {});
  const onFinish = mock((_result: PlayResult) => {});
  let player: Player | undefined;
  try {
    Object.assign(globalThis, globals);
    player = createWmPlayer({
      canvas: canvas as unknown as HTMLCanvasElement,
      identity: { chartId: "chart", versionId: "version", difficulty: 4, title: "Demo" },
      settings: { ...DEFAULT_PLAY_SETTINGS, hitVolume: 0, feedback: false },
      hasCover: false, panel, panelButtons, ...options,
      onLive, onPause, onFinish, onError() { throw new Error("unexpected player error"); },
    });
    await player.ready;
    await verify({ player, onPause, onLive, onFinish, sources: context!.sources, fetcher, frame(time, now = 500) {
      context.currentTime = time;
      const callback = pending;
      pending = undefined;
      expect(callback).toBeDefined();
      callback?.(now);
    } });
  } finally {
    player?.dispose();
    render.mockRestore();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await win.happyDOM.close();
  }
}

test("a new run and resume ignore already-held pads until release, then judge serial timing normally", async () => {
  const panel = fakePanel("on", ["A1"]);
  const button = spyOn(JudgeSession.prototype, "pressButton");
  const area = spyOn(JudgeSession.prototype, "pressArea");
  try {
    await withPlayer(panel, async ({ player, frame, onPause }) => {
      await player.start();
      frame(10);
      panel.edge("A1", true);
      frame(10);
      expect(button).not.toHaveBeenCalled();
      panel.edge("A1", false);
      panel.edge("A1", true, 475);
      frame(10);
      expect(button.mock.calls[0]?.[0]).toBe(1);
      expect(button.mock.calls[0]?.[1]).toBeCloseTo(-1.525);
      expect(area.mock.calls[0]?.[0]).toBe("A1");
      expect(area.mock.calls[0]?.[1]).toBeCloseTo(-1.525);

      player.pause();
      expect(onPause).toHaveBeenCalledTimes(1);
      await player.resume();
      frame(10); // Still in the resume countdown.
      panel.edge("C", true);
      frame(11.2);
      panel.edge("A1", true);
      panel.edge("C", true);
      frame(11.2);
      expect(area).toHaveBeenCalledTimes(1);
      panel.edge("C", false);
      panel.edge("C", true, 500);
      frame(11.2);
      expect(area.mock.calls.map(([pad]) => pad)).toEqual(["A1", "C"]);
    });
    expect(panel.listenerCount()).toBe(0);
  } finally {
    button.mockRestore();
    area.mockRestore();
  }
});

test("only loss of an established link pauses play, and sensor-only mode still judges A areas", async () => {
  const panel = fakePanel("off");
  const button = spyOn(JudgeSession.prototype, "pressButton");
  const area = spyOn(JudgeSession.prototype, "pressArea");
  try {
    await withPlayer(panel, async ({ player, frame, onPause }) => {
      await player.start();
      frame(10);
      panel.setStatus("connecting");
      panel.setStatus("error");
      expect(onPause).not.toHaveBeenCalled();
      panel.setStatus("on");
      panel.edge("A1", true, 500);
      frame(10);
      expect(area.mock.calls.map(([pad]) => pad)).toEqual(["A1"]);
      expect(button).not.toHaveBeenCalled();
      panel.edge("B1", true, 500); // Queued, not yet judged when the link drops.
      panel.setStatus("error");
      panel.setStatus("off");
      expect(onPause).toHaveBeenCalledTimes(1);
      await player.resume();
      frame(11.2);
      expect(area).toHaveBeenCalledTimes(1);
      player.dispose();
      expect(panel.listenerCount()).toBe(0);
    }, false);
  } finally {
    button.mockRestore();
    area.mockRestore();
  }
});

test("a 2x practice segment seeks and resumes in source seconds, then completes only its targets", async () => {
  const panel = fakePanel("on");
  await withPlayer(panel, async ({ player, frame, sources, onLive, onFinish }) => {
    await player.start();
    expect(sources[0]?.start.mock.calls[0]).toEqual([11.5, 0.5, 1]);
    expect(sources[0]?.playbackRate.value).toBe(2);
    frame(11.625); // Source 0.75, 25% through the selected segment.
    expect(onLive.mock.lastCall?.[0].progress).toBeCloseTo(0.25);
    player.pause();
    await player.resume();
    expect(sources[1]?.start.mock.calls[0]).toEqual([12.725, 0.75, 0.75]);
    expect(sources[1]?.playbackRate.value).toBe(2);
    frame(12.8);
    panel.edge("A3", true, 575);
    frame(12.875, 600); // The press was 25 wall ms earlier: source time 1.0.
    expect(onFinish).not.toHaveBeenCalled();
    frame(13.11, 835);
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.lastCall?.[0]).toMatchObject({ interrupted: true, record: { notes: 2, dxMax: 6, counts: { critical: 1, miss: 1 } } });
    expect(onLive.mock.lastCall?.[0].progress).toBe(1);
  }, true, { maidata: "&inote_4=(120){4}1,2,3,4,E", run: { mode: "ranked", startSec: 0.5, endSec: 1.5, playbackRate: 2 } });
});

test("local 0.25x demo reads Blobs without fetch and scores heads, holds and tracks at the segment end", async () => {
  await withPlayer(fakePanel("off"), async ({ player, frame, sources, fetcher, onFinish }) => {
    await player.start();
    expect(fetcher).not.toHaveBeenCalled();
    expect(sources[0]?.start.mock.calls[0]).toEqual([11.5, 0, 2]);
    expect(sources[0]?.playbackRate.value).toBe(0.25);
    frame(20); // Demo must catch up even if the renderer did not get all intermediate frames.
    expect(onFinish.mock.lastCall?.[0]).toMatchObject({ interrupted: true, record: { notes: 5, counts: { critical: 5, miss: 0 } } });
    expect(onFinish.mock.lastCall?.[0].record.achievement).toBeCloseTo(101);
  }, undefined, {
    assets: { maidata: new Blob(["&inote_4=(120){4}1,2h[4:1],C,3-7[0##0.5],4,E"]), audio: new Blob(["test"]) },
    run: { mode: "demo", endSec: 2, playbackRate: 0.25, mods: { allBreak: true, allEx: true } },
  });
});

test("default full public play remains ranked; a default local Blob run never does", async () => {
  for (const local of [false, true]) {
    const panel = fakePanel("on");
    const assets = local ? { maidata: new Blob(["&inote_4=(120){4}1,,,E"]), audio: new Blob(["test"]) } : undefined;
    await withPlayer(panel, async ({ player, frame, onFinish }) => {
      await player.start();
      frame(11.49);
      panel.edge("A1", true, 510);
      frame(11.51, 520);
      expect(onFinish).not.toHaveBeenCalled();
      frame(31.6);
      expect(onFinish.mock.lastCall?.[0]).toMatchObject({ interrupted: local, record: { notes: 1, counts: { critical: 1, miss: 0 } } });
    }, true, { assets });
  }
});

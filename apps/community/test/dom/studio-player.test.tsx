import { parseSimaiChart } from "@lxns-network/maimai-chart-engine/parser";
import { TimingTimeline } from "@lxns-network/maimai-chart-engine/timing";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { StudioPlayer } from "@/client/components/studio-player";
import { m } from "@/paraglide/messages.js";

const renderer = vi.hoisted(() => ({ create: vi.fn(), frame: vi.fn() }));
vi.mock("@lxns-network/maimai-chart-engine", () => ({
  TimingTimeline,
  MainRenderer: class {
    constructor() { renderer.create(); }
    setJudgmentLineDesign() {} setMirrorMode() {} setIsPlaying() {} setBackgroundImage() {} resize() {}
    renderFrame(...args: unknown[]) { renderer.frame(...args); }
  },
}));

function setup() {
  const fetcher = vi.fn(), cancel = vi.fn(), disconnect = vi.fn();
  const start = vi.fn(), stop = vi.fn(), close = vi.fn(async () => {});
  const decode = vi.fn(async () => ({ duration: 60 }));
  const source = { playbackRate: { value: 0 }, connect() {}, disconnect() {}, start, stop, loop: false, loopStart: 0, loopEnd: 0 };
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect = disconnect; });
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", cancel);
  vi.stubGlobal("AudioContext", class {
    currentTime = 0;
    resume = async () => {};
    createGain = () => ({ gain: { value: 1 }, connect() {}, disconnect() {} });
    createBufferSource = () => source;
    decodeAudioData = decode;
    close = close;
  });
  return { fetcher, cancel, disconnect, source, start, stop, close, decode };
}

const chart = parseSimaiChart("&first=0.25\n&inote_4=(120){4}1,2,3,4,E", 4);
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const slider = () => screen.getByRole<HTMLInputElement>("slider", { name: m.chart_seek() });
afterEach(() => { vi.clearAllMocks(); });

test("silent preview maps a pending editor seek and returns the scrubbing position in chart milliseconds", async () => {
  const { fetcher, decode, disconnect } = setup();
  const onLocate = vi.fn();
  const view = render(<StudioPlayer chart={chart} audio={null} durationMs={16000} seek={{ ms: 2200 }} onLocate={onLocate} />);
  await waitFor(() => expect(slider().value).toBe("2.2"));
  expect(renderer.frame).toHaveBeenLastCalledWith(chart, 4.4, 4);
  fireEvent.keyDown(slider(), { key: "ArrowRight", shiftKey: true });
  expect(slider().value).toBe("4");
  fireEvent.keyDown(slider(), { key: "ArrowLeft" });
  expect(slider().value).toBe("3.5");
  fireEvent.change(slider(), { target: { value: "3.125" } });
  fireEvent.click(button(m.studio_player_locate()));
  expect(onLocate).toHaveBeenCalledWith(3125);
  fireEvent.click(button(m.chart_preview_loop()));
  expect(button(m.chart_preview_loop()).getAttribute("aria-pressed")).toBe("true");
  fireEvent.change(slider(), { target: { value: "14" } });
  expect(button(m.chart_preview_loop()).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(button(m.chart_play()));
  await screen.findByRole("button", { name: m.chart_pause() });
  expect(fetcher).not.toHaveBeenCalled();
  expect(decode).not.toHaveBeenCalled();
  view.unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});

test("editing keeps the audio session and loop in sync with first, playback speed and the lead-in", async () => {
  const { fetcher, source, start, stop, close, decode, cancel } = setup();
  const audio = new File([new Uint8Array([0])], "track.mp3");
  const props = { chart, audio, durationMs: 16000, seek: { ms: 3500, play: true }, onLocate: vi.fn() };
  const view = render(<StudioPlayer {...props} />);
  await waitFor(() => expect(start).toHaveBeenCalledWith(0, 1.75));
  expect(slider().max).toBe("61.75");
  fireEvent.change(screen.getByRole("combobox", { name: m.chart_preview_rate() }), { target: { value: "0.75" } });
  await waitFor(() => expect(source.playbackRate.value).toBe(0.75));
  fireEvent.click(button(m.chart_preview_set_a()));
  fireEvent.change(slider(), { target: { value: "5" } });
  fireEvent.click(button(m.chart_preview_set_b()));
  fireEvent.click(button(m.chart_preview_loop()));
  await waitFor(() => expect(source.loop).toBe(true));
  expect(source.loopStart).toBe(1.75);
  expect(source.loopEnd).toBe(3.25);
  const starts = start.mock.calls.length;
  const revised = parseSimaiChart("&first=0.25\n&inote_4=(120){4}1,3,5,7,E", 4);
  view.rerender(<StudioPlayer {...props} chart={revised} />);
  expect(start).toHaveBeenCalledTimes(starts);
  expect(renderer.frame).toHaveBeenLastCalledWith(revised, 7, 4);
  view.rerender(<StudioPlayer {...props} chart={{ ...revised, firstMs: 500 }} />);
  await waitFor(() => expect(start).toHaveBeenLastCalledWith(0, 2));
  expect(source.loopStart).toBe(2);
  expect(source.loopEnd).toBe(3.5);
  expect(slider().value).toBe("3.5");
  expect(slider().max).toBe("61.5");
  expect(renderer.create).toHaveBeenCalledOnce();
  expect(decode).toHaveBeenCalledOnce();
  expect(fetcher).not.toHaveBeenCalled();
  view.unmount();
  expect(close).toHaveBeenCalledOnce();
  expect(stop).toHaveBeenCalled();
  expect(cancel).toHaveBeenCalled();
});

test("an invalidated document disposes the controller and ignores late audio decoding", async () => {
  const { close, decode, start } = setup();
  const pending = Promise.withResolvers<{ duration: number }>();
  decode.mockReturnValueOnce(pending.promise);
  const audio = new File(["audio"], "track.mp3");
  const props = { audio, durationMs: 8000, onLocate: vi.fn() };
  const view = render(<StudioPlayer {...props} chart={chart} seek={{ ms: 2200, play: true }} />);
  await waitFor(() => expect(decode).toHaveBeenCalledOnce());
  view.rerender(<StudioPlayer {...props} chart={null} />);
  expect(button(m.chart_play()).disabled).toBe(true);
  expect(close).toHaveBeenCalledOnce();
  pending.resolve({ duration: 8 });
  await pending.promise;
  expect(start).not.toHaveBeenCalled();
});

test("a phone can expand and restore the running inline preview without reloading its canvas or audio", async () => {
  const { decode, start, stop } = setup();
  const audio = new File([new Uint8Array([0])], "track.mp3");
  const props = { chart, audio, durationMs: 16000, onLocate: vi.fn(), seek: { ms: 3500, play: true } };
  const expand = vi.fn(), back = vi.fn();
  const view = render(<StudioPlayer {...props} onExpand={expand} />);
  const canvas = view.container.querySelector("canvas");
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  fireEvent.click(button(m.studio_expand_preview()));
  expect(expand).toHaveBeenCalledOnce();
  view.rerender(<StudioPlayer {...props} onBack={back} />);
  expect(view.container.querySelector("canvas")).toBe(canvas);
  fireEvent.click(button(m.studio_edit_back()));
  expect(back).toHaveBeenCalledOnce();
  view.rerender(<StudioPlayer {...props} onExpand={expand} />);
  expect(view.container.querySelector("canvas")).toBe(canvas);
  expect(button(m.chart_pause())).toBeTruthy();
  expect(slider().value).toBe("3.5");
  expect(stop).not.toHaveBeenCalled();
  expect(decode).toHaveBeenCalledOnce();
  expect(renderer.create).toHaveBeenCalledOnce();
});

test("cursor following leaves playback and loops alone, hiding preview pauses without discarding the track", async () => {
  const { decode, start, stop } = setup();
  const audio = new File([new Uint8Array([0])], "track.mp3");
  const props = { chart, audio, durationMs: 16000, onLocate: vi.fn() };
  const view = render(<StudioPlayer {...props} seek={{ ms: 3500, play: true }} />);
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  const follow = { ms: 12000, follow: true };
  view.rerender(<StudioPlayer {...props} seek={follow} />);
  expect(slider().value).toBe("3.5");
  expect(button(m.chart_pause())).toBeTruthy();
  view.rerender(<StudioPlayer {...props} hidden seek={follow} />);
  expect(stop).toHaveBeenCalledOnce();
  view.rerender(<StudioPlayer {...props} seek={follow} />);
  expect(slider().value).toBe("3.5");
  expect(button(m.chart_play())).toBeTruthy();
  fireEvent.click(button(m.chart_preview_loop()));
  view.rerender(<StudioPlayer {...props} seek={{ ms: 15000, follow: true }} />);
  expect(button(m.chart_preview_loop()).getAttribute("aria-pressed")).toBe("true");
  expect(slider().value).toBe("3.5");
  fireEvent.click(button(m.chart_preview_loop()));
  view.rerender(<StudioPlayer {...props} seek={{ ms: 7000, follow: true }} />);
  expect(slider().value).toBe("7");
  expect(decode).toHaveBeenCalledOnce();
  expect(renderer.create).toHaveBeenCalledOnce();
});

test("studio waveform shares one decode, pins the selected beat, and preserves the sample across offsets", async () => {
  const { decode, start } = setup();
  const audio = new File(["click"], "click.wav");
  const host = document.createElement("div");
  const move = vi.fn(), setFirst = vi.fn();
  const desk = {
    host, cursor: 3, first: 0.25, following: true, editable: true, locked: false,
    setFirst, setTempo: vi.fn(), setFollowing: vi.fn(), attach: vi.fn(), move, playing: vi.fn(),
  };
  const props = { chart, audio, durationMs: 16000, onLocate: vi.fn(), desk };
  const view = render(<StudioPlayer {...props} />);
  const wave = host.querySelector(".studio-wave")!;
  const action = (selector: string) => fireEvent.click(host.querySelector(selector)!);
  await waitFor(() => expect(slider().value).toBe("1.75"));
  expect(wave.getAttribute("aria-valuenow")).toBe("0");
  fireEvent.keyDown(wave, { key: "ArrowRight", shiftKey: true });
  expect(move).toHaveBeenCalledWith(1.85, true);
  action(".studio-sync");
  move.mockClear();
  fireEvent.keyDown(wave, { key: "ArrowLeft", altKey: true });
  expect(move).not.toHaveBeenCalled();
  action(".studio-align button:nth-child(2)");
  expect(setFirst).toHaveBeenCalledWith(-0.901);
  const adjusted = parseSimaiChart("&first=1.25\n&inote_4=(120){4}1,2,3,4,E", 4);
  view.rerender(<StudioPlayer {...props} chart={adjusted} desk={{ ...desk, first: 1.25 }} />);
  expect(Number(slider().value)).toBeCloseTo(0.849);
  expect(wave.getAttribute("aria-valuenow")).toBe("99");
  action(".studio-sync-play");
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(start.mock.calls[0][1]).toBeCloseTo(0.099);
  expect(move).not.toHaveBeenCalled();
  action(".studio-sync");
  await waitFor(() => expect(move).toHaveBeenCalled());
  expect(decode).toHaveBeenCalledOnce();
});

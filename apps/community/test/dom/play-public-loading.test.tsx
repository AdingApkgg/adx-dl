import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, StrictMode } from "react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import { createWmPlayer } from "@/client/game/wm-player";
import PublicChartPlay from "@/client/routes/public-chart-play";
import { m } from "@/paraglide/messages.js";
import type { PublicChartDto } from "@/shared/charts";
import { makeQueryClient } from "@/shared/query-client";

const lazyBoard = vi.hoisted(() => Promise.withResolvers<void>());
vi.mock("@/client/game/play-board", async importOriginal => {
  await lazyBoard.promise;
  return importOriginal();
});
vi.mock("@/client/game/wm-player", () => ({ createWmPlayer: vi.fn() }));

const chart: PublicChartDto = {
  id: "chart", publicId: "42", versionId: "selected", ordinal: 1, title: "Published chart", artist: "",
  description: "", credits: "", tags: [], releaseNote: "", sourceSize: 1024, author: null,
  publishedAt: "2026-10-10T00:00:00.000Z", updatedAt: "2026-10-10T00:00:00.000Z",
  summary: { title: "Published chart", artist: "", maidataMd5Base64: "hash", hasCover: false, warnings: [],
    audio: { mime: "audio/mpeg", size: 3 },
    difficulties: [{ difficulty: 4, level: "12+", noteCount: 3, durationMs: 5000, previewSupported: true }],
  },
};
const base = "/api/v1/charts/42/versions/selected/assets";
const player = vi.mocked(createWmPlayer);

function playPage(value = chart) {
  return <PublicChartPlay {...{ loaderData: { chart: value } } as ComponentProps<typeof PublicChartPlay>} />;
}

function wrapper({ children }: { children: React.ReactNode }) {
  const client = makeQueryClient();
  client.setQueryData(["me"], null);
  return <StrictMode><QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider></StrictMode>;
}

function holdAssets() {
  const requests: { url: string; signal: AbortSignal }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = String(input);
    if (!url.includes("/assets/")) throw new Error(`Unexpected request: ${url}`);
    const signal = init?.signal;
    if (!signal) throw new Error("Asset request needs a signal");
    requests.push({ url, signal });
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  return requests;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/en/charts/42/play");
  player.mockReset();
});

test("Prepare starts both versioned transfers while PlayBoard is still lazy and Back to setup cancels them", async () => {
  const requests = holdAssets();
  render(playPage(), { wrapper });
  const prepare = screen.getByRole("button", { name: m.play_prepare() });
  expect(requests).toHaveLength(0);
  fireEvent.click(prepare);
  expect(requests.map(request => request.url)).toEqual([`${base}/audio`, `${base}/maidata`]);
  expect(player).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: m.play_back_lobby() }));
  expect(requests.every(request => request.signal.aborted)).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: m.play_prepare() }));
  await act(async () => {
    lazyBoard.resolve();
    await vi.dynamicImportSettled();
  });
  expect(player).not.toHaveBeenCalled();
});

test("the board consumes the launch once in Strict Mode and version replacement cancels it", async () => {
  lazyBoard.resolve();
  const requests = holdAssets();
  const dispose = vi.fn();
  player.mockImplementation(() => ({ ready: new Promise(() => {}), start: vi.fn(), resume: vi.fn(), pause: vi.fn(), dispose }));
  const view = render(playPage(), { wrapper });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: m.play_prepare() }));
    await vi.dynamicImportSettled();
  });
  expect(player).toHaveBeenCalledTimes(1);
  expect(player.mock.calls[0]?.[0].publicLoad?.signal.aborted).toBe(false);
  expect(requests.map(request => request.url)).toEqual([`${base}/audio`, `${base}/maidata`]);
  view.rerender(playPage({ ...chart, versionId: "replacement" }));
  expect(requests.every(request => request.signal.aborted)).toBe(true);
  expect(dispose).toHaveBeenCalledTimes(1);
});

test("guest Restart checks the version again and hands the decoded audio to a fresh board", async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const buffer = { length: 48_000, numberOfChannels: 2 } as AudioBuffer;
  const decodeAudioData = vi.fn(async () => buffer);
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => new Response(
    init?.method === "HEAD" ? null : bytes, { headers: { etag: `"sha256-${"a".repeat(64)}"` } },
  ));
  const dispose = vi.fn();
  player.mockImplementation(({ onPause, publicLoad }) => ({
    ready: Promise.all([publicLoad!.maidata, publicLoad!.decodeAudio({ decodeAudioData }, publicLoad!.audioSignal)]).then(() => {}),
    start: vi.fn().mockResolvedValue(undefined), resume: vi.fn(), pause: onPause, dispose,
  }));
  render(playPage(), { wrapper });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: m.play_prepare() })); });
  const initialStart = await screen.findByRole("button", { name: m.play_start() });
  await act(async () => { fireEvent.click(initialStart); });
  fireEvent.click(screen.getByRole("button", { name: m.play_pause() }));
  fireEvent.click(screen.getByRole("button", { name: m.play_restart() }));
  const start = await screen.findByRole("button", { name: m.play_start() });
  await waitFor(() => expect(document.activeElement).toBe(start));
  expect(player).toHaveBeenCalledTimes(2);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(decodeAudioData).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
    [`${base}/audio`, "GET"], [`${base}/maidata`, "GET"], [`${base}/audio`, "HEAD"], [`${base}/maidata`, "GET"],
  ]);
});

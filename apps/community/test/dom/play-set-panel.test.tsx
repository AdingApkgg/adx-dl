import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlayCatalog } from "@/client/game/play-catalog";
import type { PlaySetItem } from "@/client/game/play-set";
import { PlaySetPanel } from "@/client/game/play-set-panel";
import { capturePlaySetRound, commitPlaySet, readPlaySet, recordPlaySetResult } from "@/client/game/play-set-session";
import type { PublicChartDto, PublicChartsPageDto } from "@/shared/charts";

const { get, list } = vi.hoisted(() => ({
  get: vi.fn<(id: string, signal?: AbortSignal) => Promise<PublicChartDto>>(),
  list: vi.fn<() => Promise<PublicChartsPageDto>>(),
}));
vi.mock("@/client/lib/browser", () => ({ getBrowserApi: () => ({}) }));
vi.mock("@/client/queries/public-charts", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/client/queries/public-charts")>(),
  publicChartsApi: () => ({ get, list }),
}));

const first = { chartId: "1", versionId: "12345678-1234-4123-8123-123456789abc", title: "First song", difficulty: 4 } satisfies PlaySetItem;
const second = { ...first, chartId: "2", title: "Second song", difficulty: 5 } satisfies PlaySetItem;
const oldVersionId = "12345678-1234-4123-8123-123456789abd";
function dto(item: PlaySetItem): PublicChartDto {
  return {
    id: `internal-${item.chartId}`, publicId: item.chartId, versionId: item.versionId, ordinal: 1, title: item.title,
    artist: "Artist", releaseNote: "", publishedAt: "", updatedAt: "", description: "", credits: "", tags: [],
    sourceSize: 1_000, author: null,
    summary: { title: "", artist: "", maidataMd5Base64: "", warnings: [], hasCover: false, audio: { mime: "audio/mpeg", size: 900 },
      difficulties: [{ difficulty: item.difficulty, previewSupported: true, noteCount: 20, durationMs: 3_000, level: "12+" }] },
  };
}
function queue() {
  for (const item of [first, second]) expect(commitPlaySet(null, { type: "add", item }).status).toBe("saved");
}
function Path() {
  const { pathname, search } = useLocation();
  return <output aria-label="Current location">{pathname}{search}</output>;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/en/play");
});
afterEach(() => {
  get.mockReset();
  list.mockReset();
  window.sessionStorage.clear();
});

test("opens the current round only after a version check, then awaits explicit next-round navigation", async () => {
  const user = userEvent.setup();
  queue();
  get.mockResolvedValueOnce(dto(first)).mockResolvedValueOnce(dto(second));
  const onOpenRound = vi.fn();
  render(<MemoryRouter initialEntries={["/en/charts/1/play?difficulty=4"]}>
    <PlaySetPanel actorId={null} current={first} onOpenRound={onOpenRound} /><Path />
  </MemoryRouter>);
  expect(screen.getByRole("link", { name: "Playable chart catalog" }).getAttribute("href")).toBe("/en/play");

  await user.click(screen.getByRole("button", { name: "Start set" }));
  await screen.findByText(/This round is ready/);
  expect(onOpenRound).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Current location").textContent).toBe("/en/charts/1/play?difficulty=4");
  const ticket = capturePlaySetRound(null, first, "full-manual");
  expect(ticket).not.toBeNull();
  act(() => {
    expect(recordPlaySetResult(null, ticket, { interrupted: false, record: { ...first, id: "first", achievement: 95, clear: "CLEAR" } })).toBe(true);
  });
  expect(screen.getByText(/95\.0000% · 1\/2 rounds complete/)).toBeTruthy();
  expect(capturePlaySetRound(null, second, "full-manual")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Open next round" }));
  expect(screen.getByLabelText("Current location").textContent).toBe("/en/charts/2/play?difficulty=5");
  expect(capturePlaySetRound(null, second, "full-manual")).not.toBeNull();
  expect(onOpenRound).toHaveBeenCalledTimes(2);
});

test("rejects a stale published version and ignores a late response after ending the challenge", async () => {
  const user = userEvent.setup();
  queue();
  let resolve!: (value: PublicChartDto) => void;
  get.mockResolvedValueOnce(dto({ ...first, versionId: oldVersionId }))
    .mockImplementationOnce(() => new Promise(res => { resolve = res; }));
  const onOpenRound = vi.fn();
  render(<MemoryRouter><PlaySetPanel actorId={null} current={first} onOpenRound={onOpenRound} /></MemoryRouter>);

  await user.click(screen.getByRole("button", { name: "Start set" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/no longer playable/);
  expect(capturePlaySetRound(null, first, "full-manual")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Open current round" }));
  await user.click(screen.getByRole("button", { name: "End challenge" }));
  expect(get.mock.calls[1]?.[1]?.aborted).toBe(true);
  await act(async () => { resolve(dto(first)); });
  expect(onOpenRound).not.toHaveBeenCalled();
  expect(readPlaySet(null)?.state).toEqual({ queue: [first, second], challenge: null });
  expect(screen.queryByRole("alert")).toBeNull();
});

test("catalog queues the chosen public difficulty and keeps the guest queue out of a different viewer", async () => {
  const user = userEvent.setup();
  const chart = dto(first);
  chart.summary.difficulties.push({ ...chart.summary.difficulties[0], difficulty: 5 });
  list.mockResolvedValue({ items: [chart], nextCursor: null });
  const client = new QueryClient();
  const scene = (actorId: string | null) => <QueryClientProvider client={client}><MemoryRouter>
    <PlayCatalog actorId={actorId} />
  </MemoryRouter></QueryClientProvider>;
  const view = render(scene(null));
  await user.selectOptions(await screen.findByRole("combobox", { name: "Difficulty for First song" }), "5");
  expect(screen.getByRole("link", { name: "Open chart" }).getAttribute("href")).toBe("/en/charts/1/play?difficulty=5");
  await user.click(screen.getByRole("button", { name: "Add to set" }));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "In set" }).disabled).toBe(true);
  expect(readPlaySet(null)?.state.queue).toEqual([{ ...first, difficulty: 5 }]);
  view.rerender(scene("other-viewer"));
  expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Add to set" })).disabled).toBe(false);
  expect(readPlaySet("other-viewer")?.state.queue).toEqual([]);
});

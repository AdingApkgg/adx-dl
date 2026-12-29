import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { ChartPublication } from "@/client/components/chart-publication";
import { m } from "@/paraglide/messages.js";
import type { ChartDto, ChartVersionDto } from "@/shared/charts";

const api = vi.hoisted(() => ({
  publish: vi.fn(),
  get: vi.fn(),
}));

vi.mock("@/client/queries/charts", () => ({ chartsApi: () => api }));
vi.mock("@/client/lib/browser", () => ({ getRenderApi: () => ({}) }));
vi.mock("@/client/components/private-chart-preview", () => ({ PrivateChartPreview: () => null }));

const version: ChartVersionDto = {
  id: "first",
  ordinal: 1,
  sourceFileId: "source",
  sourceSize: 4096,
  releaseNote: "",
  createdAt: "",
  summary: {
    title: "Chart",
    artist: "Artist",
    maidataMd5Base64: "",
    difficulties: [{ difficulty: 4, level: "12", noteCount: 3, durationMs: 5000, previewSupported: true }],
    warnings: [{ code: "AUDIO_MISSING" }],
    audio: null,
    hasCover: false,
  },
};

const draft: ChartDto = {
  id: "draft",
  publicId: null,
  revision: 7,
  currentVersionId: "second",
  versions: [version, { ...version, id: "second", ordinal: 2 }],
  title: "Chart",
  artist: "Artist",
  description: "",
  credits: "",
  tags: [],
  publication: null,
  publicationPending: false,
  createdAt: "",
  updatedAt: "",
};

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function mountPublication(chart: ChartDto) {
  const refresh = vi.fn(async (_chart: ChartDto) => {});
  const view = (value: ChartDto) => (
    <MemoryRouter initialEntries={["/me/charts/draft#publication"]}>
      <ChartPublication chart={value} busy={false} setBusy={() => {}} refresh={refresh} />
    </MemoryRouter>
  );
  const { rerender } = render(view(chart));
  return { refresh, update: (chart: ChartDto) => rerender(view(chart)) };
}

test("review uses the current chart and requests confirmation again after a revision change", async () => {
  const { update } = mountPublication(draft);
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: m.chart_publication_review() }));
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.getByText(m.chart_publication_package())).toBeTruthy();
  const notice = screen.getAllByText(m.chart_warning_audio())[0];
  expect(notice.closest("details")).toBeNull();
  expect(screen.queryByText(/SHA256/)).toBeNull();
  expect(api.publish).not.toHaveBeenCalled();

  update({ ...draft, revision: 8, title: "Edited" });
  expect(screen.queryByRole("button", { name: m.chart_publication_confirm() })).toBeNull();
  expect(screen.getByRole("button", { name: m.chart_publication_review_again() })).toBeTruthy();

  const newest = { ...version, id: "third", ordinal: 3 };
  update({ ...draft, revision: 9, currentVersionId: newest.id, versions: [...draft.versions, newest] });
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("button", { name: m.chart_publication_confirm() })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: m.chart_publication_review_again() }));
  expect(screen.getByRole("button", { name: m.chart_publication_confirm() })).toBeTruthy();
  expect(api.publish).not.toHaveBeenCalled();
});

const published: ChartDto = {
  ...draft,
  revision: 8,
  publicId: "42",
  publication: {
    title: draft.title, artist: draft.artist, description: "", credits: "", tags: [],
    versionId: "second", releaseNote: "", publishedAt: "", updatedAt: "",
  },
};

test.each(["unchanged", "changed", "published", "pending"])("backup rechecks a reviewed publication (%s)", async state => {
  const changed = { ...draft, title: "Changed while waiting" };
  api.publish.mockResolvedValueOnce({ mode: "waiting", seconds: 2 }).mockResolvedValue(published);
  if (state === "pending") api.get.mockResolvedValueOnce({ ...published, publicationPending: true });
  api.get.mockResolvedValue(state === "changed" ? changed : state === "unchanged" ? draft : published);
  const { refresh } = mountPublication(draft);
  fireEvent.click(screen.getByRole("button", { name: m.chart_publication_review() }));
  vi.useFakeTimers();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: m.chart_publication_confirm() })); });
  expect(screen.getByText(m.chart_publication_wait_backup())).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
  if (state === "pending") {
    expect(api.publish).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
  }
  expect(refresh).toHaveBeenCalledWith(state === "changed" ? changed : published);
  expect(api.get).toHaveBeenCalledTimes(state === "pending" ? 2 : 1);
  expect(api.publish).toHaveBeenCalledTimes(state === "unchanged" ? 2 : 1);
  if (state === "unchanged") {
    expect(api.publish.mock.invocationCallOrder[1]).toBeGreaterThan(api.get.mock.invocationCallOrder[0]);
    expect(api.publish).toHaveBeenLastCalledWith("draft", 7, "second");
  }
  if (state !== "changed") expect(screen.getByText(m.chart_publication_saved())).toBeTruthy();
});

test("an ambiguous publication response triggers a read but never repeats the PUT", async () => {
  api.publish.mockRejectedValueOnce(new TypeError("Connection lost"));
  api.get.mockResolvedValue(draft);
  const { refresh } = mountPublication(draft);
  fireEvent.click(screen.getByRole("button", { name: m.chart_publication_review() }));
  fireEvent.click(screen.getByRole("button", { name: m.chart_publication_confirm() }));
  await waitFor(() => expect(refresh).toHaveBeenCalledWith(draft));
  expect(api.publish).toHaveBeenCalledTimes(1);
});

test("publishing the reviewed version enables the public page and copy action", async () => {
  api.publish.mockResolvedValue(published);
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { clipboard: { writeText }, share: vi.fn() });

  const { refresh, update } = mountPublication(draft);
  fireEvent.click(screen.getByRole("button", { name: m.chart_publication_review() }));
  fireEvent.click(screen.getByRole("button", { name: m.chart_publication_confirm() }));
  await waitFor(() => expect(refresh).toHaveBeenCalledWith(published));
  expect(api.publish).toHaveBeenCalledWith("draft", 7, "second");

  update(published);
  expect(screen.getByRole("link", { name: m.chart_publication_view() }).getAttribute("href")).toBe("/charts/42");
  fireEvent.click(screen.getByRole("button", { name: "复制公开链接" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://community.test/charts/42"));
  expect(navigator.share).not.toHaveBeenCalled();
});

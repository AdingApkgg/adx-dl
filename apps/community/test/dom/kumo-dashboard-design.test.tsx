import { QueryClientProvider, dehydrate } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import Charts from "@/client/routes/charts";
import Workbench from "@/client/routes/workbench";
import DashMediaDetail from "@/client/routes/dash-media-detail";
import DashStatsPage from "@/client/routes/dash-stats";
import { chartsQuery, workbenchQuery } from "@/client/queries/charts";
import { localDraftsQuery } from "@/client/queries/local-drafts";
import type { DashMediaDetail as MediaDetail } from "@/shared/dash-media";
import { createApiClient } from "@/shared/api-client";
import { makeQueryClient } from "@/shared/query-client";
import type { DashStats } from "@/shared/community-stats";
import { m } from "@/paraglide/messages.js";
import { metricName, statNumber } from "@/client/components/community-stats";

const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", () => ({ getRenderApi: () => api, getBrowserApi: () => api }));
const ChartsPage = Charts as unknown as ComponentType<{
  loaderData: { dehydratedState: ReturnType<typeof dehydrate> };
}>;
const StatsPage = DashStatsPage as unknown as ComponentType<{ loaderData: DashStats }>;
const WorkbenchPage = Workbench as unknown as ComponentType<{ loaderData: { actor: string; dehydratedState: ReturnType<typeof dehydrate> } }>;
const MediaPage = DashMediaDetail as unknown as ComponentType<{ loaderData: { item: MediaDetail; page: number } }>;
afterEach(() => { vi.unstubAllGlobals(); });

function route(element: React.ReactNode, initialEntry: string) {
  const router = createMemoryRouter([{ path: "*", element }], { initialEntries: [initialEntry] });
  render(<RouterProvider router={router} />);
}

test("private chart filters expose a named search landmark and visible labels without losing selected values", () => {
  const client = makeQueryClient();
  client.setQueryData(chartsQuery(api, undefined, { q: "星", status: "draft" }).queryKey, {
    items: [], nextCursor: null,
    usage: { usedBytes: 0, reservedBytes: 0, quotaBytes: 1024 },
  });
  route(<QueryClientProvider client={client}><ChartsPage loaderData={{ dehydratedState: dehydrate(client) }} /></QueryClientProvider>, "/me/charts?q=星&status=draft");

  // A placeholder/aria-label alone disappears as soon as the user enters a query.
  const search = screen.getByRole("search", { name: m.public_charts_search() });
  const query = within(search).getByRole("searchbox", { name: m.public_charts_search() }) as HTMLInputElement;
  const status = within(search).getByRole("combobox", { name: m.chart_metadata_status() }) as HTMLSelectElement;
  expect(query.value).toBe("星");
  expect(status.value).toBe("draft");
  expect(query.labels?.[0]?.textContent).toContain(m.public_charts_search());
  expect(status.labels?.[0]?.textContent).toContain(m.chart_metadata_status());
  expect(within(search).getByRole("button", { name: m.public_charts_search() }).getAttribute("type")).toBe("submit");
});

test("workbench filters keep visible labels alongside active filters", () => {
  const client = makeQueryClient();
  client.setQueryData(["me"], { id: "alice", status: "active" });
  client.setQueryData(localDraftsQuery("alice").queryKey, []);
  client.setQueryData(workbenchQuery(api, "alice", { q: "星", status: "draft", changed: false, warnings: false, pending: false }).queryKey, {
    items: [], nextCursor: null, targets: [],
    counts: { total: 4, private: 2, published: 2, changed: 1, warnings: 1, pending: 1, hidden: 0 },
    usage: { usedBytes: 0, reservedBytes: 0, quotaBytes: 1024 },
  });
  route(<QueryClientProvider client={client}><WorkbenchPage loaderData={{ actor: "alice", dehydratedState: dehydrate(client) }} /></QueryClientProvider>, "/me/workbench?q=星&status=draft");
  const search = screen.getByRole("search", { name: m.public_charts_search() });
  const query = within(search).getByRole("searchbox", { name: m.public_charts_search() }) as HTMLInputElement;
  const status = within(search).getByRole("combobox", { name: m.chart_metadata_status() }) as HTMLSelectElement;
  expect(query.labels?.[0]?.textContent).toContain(m.public_charts_search());
  expect(status.labels?.[0]?.textContent).toContain(m.chart_metadata_status());
  expect(query.value).toBe("星");
  expect(status.value).toBe("draft");
});

test("nonempty media detail preserves reference URLs and commits a trimmed note without duplicate submission", async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ note: "Reviewed note" }), { headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  const item: MediaDetail = {
    key: "abc123", name: "Cover artwork", note: "Initial note", referenceCount: 1, hasNext: true,
    references: [{ kind: "chart", name: "Referenced chart", publicId: "42", uses: [{ kind: "preview", label: "cover" }] }],
  };
  route(<MediaPage loaderData={{ item, page: 2 }} />, "/dash/media/abc123?page=2");
  expect(screen.getByRole("link", { name: "Referenced chart" }).getAttribute("href")).toBe("/charts/42");
  expect(screen.getByRole("link", { name: m.chart_previous() }).getAttribute("href")).toBe("/dash/media/abc123");
  expect(screen.getByRole("link", { name: m.chart_next() }).getAttribute("href")).toBe("/dash/media/abc123?page=3");
  const note = screen.getByRole("textbox", { name: m.dash_media_note() });
  const save = screen.getByRole("button", { name: m.dash_media_note_save() }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(note, { target: { value: "  Reviewed note  " } });
  expect(save.disabled).toBe(false);
  fireEvent.click(save);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe(m.dash_media_note_saved()));
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(new URL(url).pathname).toBe("/api/v1/dash/media/abc123/note");
  expect(init.method).toBe("PUT");
  expect(JSON.parse(String(init.body))).toEqual({ note: "Reviewed note" });
  expect((note as HTMLTextAreaElement).value).toBe("Reviewed note");
  expect(save.disabled).toBe(true);
});

const stats: DashStats = {
  totals: { views: 1234, downloads: 20, likes: 3, favorites: 4, charts: 2, top: [] },
  period: { views: 1234, downloads: 20, likes: 3, favorites: 4 },
  series: [
    { day: "2026-12-08", views: 1200, downloads: 18, likes: 2, favorites: 3 },
    { day: "2026-12-09", views: 34, downloads: 2, likes: 1, favorites: 1 },
  ],
  top: [{ publicId: "123", title: "Long nonempty chart title", views: 1234, downloads: 20, likes: 3, favorites: 4 }],
};

test("statistics filters are discoverable by name and retain the requested period and ranking", () => {
  route(<StatsPage loaderData={stats} />, "/dash/stats?days=7&sort=likes");
  const search = screen.getByRole("search", { name: m.stats_title() });
  expect((within(search).getByRole("combobox", { name: m.stats_period() }) as HTMLSelectElement).value).toBe("7");
  expect((within(search).getByRole("combobox", { name: m.stats_rank_by() }) as HTMLSelectElement).value).toBe("likes");
});

test("nonempty daily data keeps a keyboard reachable named table with column and date row headers", () => {
  route(<StatsPage loaderData={stats} />, "/dash/stats");
  fireEvent.click(screen.getByText(m.stats_daily_table(), { selector: "summary" }));
  const scroll = screen.getByRole("region", { name: m.stats_daily_table() });
  expect(scroll.getAttribute("tabindex")).toBe("0");
  scroll.focus();
  expect(document.activeElement).toBe(scroll);
  const table = within(scroll).getByRole("table", { name: m.stats_daily_table() });
  expect(within(table).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual([
    m.stats_date(), metricName("views"), metricName("downloads"), metricName("likes"), metricName("favorites"),
  ]);
  expect(within(table).getAllByRole("columnheader").every(cell => cell.getAttribute("scope") === "col")).toBe(true);
  expect(within(table).getAllByRole("rowheader").map(cell => cell.textContent)).toEqual(["2026-12-09", "2026-12-08"]);
  expect(within(table).getByRole("rowheader", { name: "2026-12-08" }).getAttribute("scope")).toBe("row");
  const latest = within(table).getByRole("rowheader", { name: "2026-12-09" }).closest("tr")!;
  expect(within(latest).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["34", "2", "1", "1"]);
  expect(within(table).getByRole("cell", { name: statNumber(1200) })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Long nonempty chart title" }).getAttribute("href")).toBe("/charts/123");
});

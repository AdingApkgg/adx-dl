import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, test } from "vitest";
import { PlayHistory } from "@/client/game/play-history";
import type { PlayRecord } from "@/client/game/play-storage";
import { getRenderApi } from "@/client/lib/browser";
import { gameHistoryQuery } from "@/client/queries/play-scores";
import AllPlayHistory, { meta } from "@/client/routes/play-history";

beforeEach(() => {
  window.history.replaceState(null, "", "/en/charts/example/play");
});

const older: PlayRecord = {
  id: "older", ruleVersion: "b71c722", chartId: "pulse", versionId: "old-pressing", difficulty: 4, title: "Pulse",
  at: Date.UTC(2026, 0, 1), achievement: 99.9876, clear: "FC", combo: 3, notes: 3,
  dxScore: 7, dxMax: 9, counts: { critical: 1, perfect: 2, great: 0, good: 0, miss: 0 },
  early: 1, late: 1, averageMs: -4.25,
};
const newer: PlayRecord = {
  ...older, id: "newer", versionId: "new-pressing", difficulty: 5, at: Date.UTC(2026, 0, 2), achievement: 94.5,
};
const other: PlayRecord = {
  ...older, id: "other", chartId: "night", title: "Night Run", at: Date.UTC(2026, 0, 3), achievement: 80,
};

function versions() {
  return screen.getAllByText(/^Version /).map((node) => node.textContent);
}

test("the global history title covers account history without calling it local", async () => {
  window.history.replaceState(null, "", "/en/play/history");
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["me"], { id: "account", status: "active" });
  client.setQueryData(gameHistoryQuery(getRenderApi(), "account", {}).queryKey, { items: [older], best: null });
  render(<QueryClientProvider client={client}><MemoryRouter><AllPlayHistory /></MemoryRouter></QueryClientProvider>);

  expect(await screen.findByRole("region", { name: "Account play history" })).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Play history");
  expect(meta()[0]?.title).toMatch(/^Play history - /);
});

test("identifies the achievement metric and keeps judgment counts behind the run disclosure", async () => {
  const user = userEvent.setup();
  render(<PlayHistory records={[older]} />);

  const run = screen.getByRole("listitem");
  const details = run.querySelector("details");
  const summary = within(run).getByText("Judgment details");
  expect(details?.open).toBe(false);
  expect(within(run).getByText("99.9876%").previousElementSibling?.textContent).toBe("Achievement");
  await user.click(summary);
  expect(details?.open).toBe(true);
  expect(within(run).getByText("Critical perfect").nextElementSibling?.textContent).toBe("1");
});

test("shows versioned records with localized replay links and sorts without mutating records", async () => {
  const user = userEvent.setup();
  const records = Object.freeze([older, newer]);
  render(<PlayHistory records={records} allCharts />);

  expect(versions()).toEqual(["Version new-pressing", "Version old-pressing"]);
  const link = screen.getByRole("link", { name: "Play current version of Pulse (EXPERT)" });
  expect(link.getAttribute("href")).toBe("/en/charts/pulse/play?difficulty=4");
  expect(screen.getByText("99.9876%")).toBeTruthy();

  await user.selectOptions(screen.getByRole("combobox", { name: "Sort by" }), "achievement");
  expect(versions()).toEqual(["Version old-pressing", "Version new-pressing"]);
});

test("uses a generic difficulty label for records outside the public slots", () => {
  render(<PlayHistory records={[{ ...older, difficulty: 8 }]} />);

  expect(screen.getByRole("option", { name: "Difficulty 8" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Play current version of Pulse (Difficulty 8)" })).toBeTruthy();
});

test("combines chart and difficulty filters and recovers from no matches", async () => {
  const user = userEvent.setup();
  render(<PlayHistory records={[older, newer, other]} allCharts />);

  await user.type(screen.getByRole("searchbox", { name: "Search chart titles" }), "  PULSE ");
  await user.selectOptions(screen.getByRole("combobox", { name: "Difficulty" }), "4");
  expect(versions()).toEqual(["Version old-pressing"]);
  expect(screen.queryByText("Night Run")).toBeNull();

  const search = screen.getByRole("searchbox", { name: "Search chart titles" });
  await user.clear(search);
  await user.type(search, "not in history");
  expect(screen.getByText("No runs match these filters.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(versions()).toHaveLength(3);
  expect(document.activeElement).toBe(search);
});

test("has an empty state and omits chart search and removal in read-only per-chart history", () => {
  const { rerender } = render(<PlayHistory records={[]} />);
  expect(screen.getByText("Finish a run to see it here.")).toBeTruthy();
  rerender(<PlayHistory records={[older]} />);
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove record" })).toBeNull();
});

function HistoryOwner({ remove }: { remove: (id: string) => Promise<void> }) {
  const [records, setRecords] = useState([older]);
  return <PlayHistory records={records} onDelete={async (id) => {
    await remove(id);
    setRecords((current) => current.filter((record) => record.id !== id));
  }} />;
}

test("removes only after confirmation and lets the caller retry a failed removal", async () => {
  const user = userEvent.setup();
  const calls: string[] = [];
  render(<HistoryOwner remove={async (id) => {
    calls.push(id);
    if (calls.length === 1) throw new Error("storage not available");
  }} />);

  await user.click(screen.getByRole("button", { name: "Remove record" }));
  const dialog = screen.getByRole("alertdialog", { name: "Remove record" });
  expect(calls).toEqual([]);
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(calls).toEqual([]);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

  await user.click(screen.getByRole("button", { name: "Remove record" }));
  const reopened = screen.getByRole("alertdialog");
  await user.click(within(reopened).getByRole("button", { name: "Remove record" }));
  expect(await within(reopened).findByRole("alert")).toBeTruthy();
  expect(calls).toEqual(["older"]);
  await user.click(within(reopened).getByRole("button", { name: "Remove record" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(screen.getByText("Finish a run to see it here.")).toBeTruthy();
  expect(calls).toEqual(["older", "older"]);
});

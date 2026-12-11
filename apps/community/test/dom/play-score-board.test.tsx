import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { PlayScoreBoard } from "@/client/game/play-score-board";
import { getRenderApi } from "@/client/lib/browser";
import { gameBoardQuery } from "@/client/queries/play-scores";
import type { PlayScoreBoardDto, PlayScoreRowDto } from "@/shared/play-scores";

test("exposes a named score table with the podium and remaining ranks in order", () => {
  window.history.replaceState(null, "", "/en/charts/example/play");
  const scope = { chartId: "example", versionId: "v1", difficulty: 5, ruleVersion: "c2ed50a" as const };
  const items: PlayScoreRowDto[] = ["Winner", "Runner-up", "Third", "Fourth"].map((name, index) => ({
    player: { publicId: String(index + 11), name }, achievement: 100 - index, dxScore: 9, dxMax: 9,
    combo: 3, notes: 3, submittedAt: "2026-01-01T00:00:00.000Z",
  }));
  const data: PlayScoreBoardDto = { versionId: scope.versionId, difficulty: scope.difficulty, ruleVersion: scope.ruleVersion, items, own: null };
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(gameBoardQuery(getRenderApi(), scope, null).queryKey, data);
  render(<QueryClientProvider client={client}><MemoryRouter><PlayScoreBoard scope={scope} actorId={null} /></MemoryRouter></QueryClientProvider>);

  const table = screen.getByRole("table", { name: "Player scores" });
  expect(within(table).getAllByRole("columnheader").map(header => header.textContent)).toEqual(["Rank", "Player", "Achievement", "DX score"]);
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows.map(row => within(row).getByRole("rowheader").textContent)).toEqual(["Winner", "Runner-up", "Third", "Fourth"]);
  expect(rows.map(row => within(row).getAllByRole("cell")[0]?.textContent)).toEqual(["1", "2", "3", "4"]);
  expect(within(rows[0]).getByRole("cell", { name: "100.0000%" })).toBeTruthy();
  expect(within(rows[0]).getByRole("link", { name: "Winner" }).getAttribute("href")).toBe("/en/u/11");
});

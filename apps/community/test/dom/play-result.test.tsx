import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { PlayResultCard } from "@/client/game/play-result";
import type { PlayResult } from "@/client/game/wm-player";

const result: PlayResult = {
  record: {
    id: "record", ruleVersion: "c2ed50a", chartId: "chart", versionId: "version", difficulty: 5, title: "Test chart", at: 0,
    achievement: 99.1, clear: "CLEAR", combo: 2, notes: 2, dxScore: 5, dxMax: 6,
    counts: { critical: 1, perfect: 1, great: 0, good: 0, miss: 0 }, early: 1, late: 0, averageMs: -2,
  },
  timing: { count: 2, onTime: 1, fast: 1, late: 0, avgMs: -2, stdDevMs: 2 },
  histogram: { count: 2, minMs: -25, maxMs: 25, bins: [1, 1], underflow: 0, overflow: 0 },
  interrupted: false,
};

beforeEach(() => window.history.replaceState(null, "", "/en/charts/chart/play"));

test.each([[99, "+0.1000%"], [99.2, "-0.1000%"], [99.1, "0.0000%"]] as const)(
  "compares the completed run against the previous best %s", (previousBest, delta) => {
    render(<PlayResultCard result={result} previousBest={previousBest} saveStatus="saved" />);
    expect(screen.getByText(`Versus previous best: ${delta}`)).toBeTruthy();
  },
);

test("shows the replay action before the breakdown and does not compare practice to a best", () => {
  render(<PlayResultCard result={{ ...result, interrupted: true }} previousBest={100} saveStatus={null}
    actions={<button type="button">Play again</button>} />);
  const replay = screen.getByRole("button", { name: "Play again" });
  const timing = screen.getByRole("heading", { name: /timing/i });
  expect(Boolean(replay.compareDocumentPosition(timing) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  expect(screen.queryByText(/Versus previous best/)).toBeNull();
});

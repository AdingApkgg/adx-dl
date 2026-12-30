import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { PlayBoard } from "@/client/game/play-board";
import { PlayResultCard } from "@/client/game/play-result";
import { DEFAULT_PLAY_SETTINGS } from "@/client/game/play-storage";
import { TimingStatistics } from "@/client/game/wm/timing-stats";
import type { PlayIdentity, PlayResult } from "@/client/game/wm-player";

// Keep the DOM/focus behavior real; Web Audio and the canvas renderer need a browser.
vi.mock("@/client/game/wm-player", () => ({
  createWmPlayer: () => ({
    ready: Promise.resolve(),
    start: () => Promise.resolve(),
    resume: () => Promise.resolve(),
    pause() {},
    dispose() {},
  }),
}));

const identity = { chartId: "chart", versionId: "v1", title: "Night Circuit", difficulty: 4 } satisfies PlayIdentity;

function resultFor(achievement: number, timing = new TimingStatistics()): PlayResult {
  return {
    record: {
      ...identity, ruleVersion: "c2ed50a", id: "run", at: 1000, achievement, clear: "CLEAR",
      combo: 41, notes: 50, dxScore: 134, dxMax: 150,
      counts: { critical: 43, perfect: 4, great: 1, good: 1, miss: 1 },
      early: timing.summary().fast, late: timing.summary().late, averageMs: timing.summary().avgMs,
    },
    timing: timing.summary(), histogram: timing.histogram(), interrupted: false,
  };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/en/charts/example/play");
});

test("shows the current song and difficulty without losing start or playfield focus", async () => {
  render(<PlayBoard identity={identity} settings={DEFAULT_PLAY_SETTINGS} hasCover={false}
    difficultyLabel="Expert 12+" onFinish={() => {}} onQuit={() => {}} />);

  const start = await screen.findByRole("button", { name: "Start playing" });
  await waitFor(() => expect(document.activeElement).toBe(start));
  expect(screen.getByText("Night Circuit")).toBeTruthy();
  expect(screen.getByText("Expert 12+")).toBeTruthy();

  fireEvent.click(start);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Rhythm game playfield")));
  expect(screen.getByRole("progressbar", { name: "Song progress" })).toBeTruthy();
});

test("keeps the result focus target, song identity and route actions inside the result", () => {
  render(<PlayResultCard result={resultFor(99.5)} saveStatus="saved" difficultyLabel="Expert 12+"
    cover={<span role="img" aria-label="Song cover" />}
    actions={<button type="button">Play again</button>} />);

  const result = within(screen.getByRole("region", { name: "Play result" }));
  expect(document.activeElement).toBe(result.getByRole("heading", { name: "Play result" }));
  expect(result.getByRole("img", { name: "Song cover" })).toBeTruthy();
  expect(result.getByText("Night Circuit")).toBeTruthy();
  expect(result.getByText("Expert 12+")).toBeTruthy();
  expect(result.getByRole("button", { name: "Play again" })).toBeTruthy();
});

test.each([[99.4999, "SS"], [99.5, "SS+"], [100.5, "SSS+"]] as const)(
  "displays the achievement grade independently of the clear status at %s%%",
  (achievement, grade) => {
    render(<PlayResultCard result={resultFor(achievement)} saveStatus="saved" />);
    expect(screen.getByText(grade)).toBeTruthy();
    expect(screen.getByText("Clear")).toBeTruthy();
  },
);

test("reports actual judgment counts and signed timing in separate summaries", () => {
  const timing = new TimingStatistics();
  timing.record("tap", -0.018, "perfect");
  timing.record("tap", 0.012, "perfect");
  timing.record("tap", 0.024, "great");
  render(<PlayResultCard result={resultFor(99.5, timing)} saveStatus="saved" />);

  const judgments = within(screen.getByRole("region", { name: "Judgment details" }));
  expect(judgments.getByText("Critical perfect").nextElementSibling?.textContent).toBe("43");
  expect(judgments.getByText("Miss").nextElementSibling?.textContent).toBe("1");

  const distribution = within(screen.getByRole("region", { name: "Hit timing distribution (fast / late)" }));
  expect(distribution.getByText("Early").nextElementSibling?.textContent).toBe("1");
  expect(distribution.getByText("Late").nextElementSibling?.textContent).toBe("2");
  expect(distribution.getByText("Average timing offset").nextElementSibling?.textContent).toBe("6.00 ms");
});

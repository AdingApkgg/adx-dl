import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { PlayBoard } from "@/client/game/play-board";
import { DEFAULT_PLAY_SETTINGS } from "@/client/game/play-storage";
import { createWmPlayer, type PlayIdentity } from "@/client/game/wm-player";

vi.mock("@/client/game/wm-player", () => ({ createWmPlayer: vi.fn() }));

const identity = { chartId: "chart", versionId: "v1", title: "Night Circuit", difficulty: 4 } satisfies PlayIdentity;
const practiceRule = "Resumed runs are practice only and won’t count toward records or play popularity.";
const playerFactory = vi.mocked(createWmPlayer);

beforeEach(() => {
  window.history.replaceState(null, "", "/en/charts/example/play");
  playerFactory.mockReset().mockImplementation(({ onPause }) => ({
    ready: Promise.resolve(),
    start: vi.fn().mockResolvedValue(undefined),
    resume: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(onPause),
    dispose: vi.fn(),
  }));
});

async function playAndPause() {
  fireEvent.click(await screen.findByRole("button", { name: "Start playing" }));
  const pause = screen.getByRole<HTMLButtonElement>("button", { name: "Pause" });
  await waitFor(() => expect(pause.disabled).toBe(false));
  fireEvent.click(pause);
  return pause;
}

const boardProps = { identity, settings: DEFAULT_PLAY_SETTINGS, hasCover: false, difficultyLabel: "Expert 12+" };

function RestartableSession({ onRestart, onQuit, onFinish }: Pick<ComponentProps<typeof PlayBoard>, "onRestart" | "onQuit" | "onFinish">) {
  const [run, setRun] = useState(0);
  return <PlayBoard key={run} {...boardProps} onQuit={onQuit} onFinish={onFinish}
    onRestart={() => { onRestart?.(); setRun(current => current + 1); }} />;
}

test("prepares the song and cover in a named stage and focuses Start before handing off to the field", async () => {
  render(<PlayBoard {...boardProps} cover={<img src="/cover.webp" alt="" />} onQuit={vi.fn()} onFinish={vi.fn()} />);

  const ready = within(await screen.findByRole("region", { name: "Ready to play" }));
  expect(ready.getByText(identity.title)).toBeTruthy();
  expect(ready.getByText("Expert 12+")).toBeTruthy();
  expect(ready.getByAltText("").getAttribute("src")).toBe("/cover.webp");
  expect(ready.getByRole("button", { name: "Back to setup" })).toBeTruthy();
  const start = ready.getByRole("button", { name: "Start playing" });
  await waitFor(() => expect(document.activeElement).toBe(start));

  fireEvent.click(start);
  await waitFor(() => expect(screen.queryByRole("region", { name: "Ready to play" })).toBeNull());
  expect(document.activeElement).toBe(screen.getByLabelText("Rhythm game playfield"));
});

test("explains the practice consequence on pause and restores field focus on resume", async () => {
  const onQuit = vi.fn();
  const onFinish = vi.fn();
  render(<PlayBoard {...boardProps} onQuit={onQuit} onFinish={onFinish} />);

  const pause = await playAndPause();
  const paused = within(await screen.findByRole("region", { name: "Paused" }));
  expect(paused.getByText(practiceRule)).toBeTruthy();
  const resume = paused.getByRole("button", { name: "Resume playing", description: practiceRule });
  expect(document.activeElement).toBe(resume);
  expect(paused.queryByRole("button", { name: "Restart from the beginning" })).toBeNull();
  expect(onFinish).not.toHaveBeenCalled();

  fireEvent.click(resume);
  await waitFor(() => expect(pause.disabled).toBe(false));
  expect(document.activeElement).toBe(screen.getByLabelText("Rhythm game playfield"));
  expect(playerFactory.mock.results[0]?.value.resume).toHaveBeenCalledOnce();

  fireEvent.click(pause);
  fireEvent.click(await screen.findByRole("button", { name: "Abandon run" }));
  expect(onQuit).toHaveBeenCalledOnce();
  expect(onFinish).not.toHaveBeenCalled();
});

test("keyboard restart leaves the paused player behind and returns to a freshly prepared, focused board", async () => {
  const user = userEvent.setup();
  const onQuit = vi.fn();
  const onFinish = vi.fn();
  const onRestart = vi.fn();
  render(<RestartableSession onRestart={onRestart} onQuit={onQuit} onFinish={onFinish} />);
  expect(screen.queryByRole("button", { name: "Restart from the beginning" })).toBeNull();
  await playAndPause();
  const oldPlayer = playerFactory.mock.results[0]?.value;
  const paused = within(await screen.findByRole("region", { name: "Paused" }));
  await user.tab();
  expect(document.activeElement).toBe(paused.getByRole("button", { name: "Restart from the beginning" }));
  await user.keyboard("{Enter}");

  const start = await screen.findByRole("button", { name: "Start playing" });
  await waitFor(() => expect(document.activeElement).toBe(start));
  expect(onRestart).toHaveBeenCalledOnce();
  expect(playerFactory).toHaveBeenCalledTimes(2);
  expect(oldPlayer.dispose).toHaveBeenCalledOnce();
  expect(oldPlayer.start).toHaveBeenCalledOnce();
  expect(oldPlayer.resume).not.toHaveBeenCalled();
  expect(playerFactory.mock.results[1]?.value.start).not.toHaveBeenCalled();
  expect(onQuit).not.toHaveBeenCalled();
  expect(onFinish).not.toHaveBeenCalled();
});

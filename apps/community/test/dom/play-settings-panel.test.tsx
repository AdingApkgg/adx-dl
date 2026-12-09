import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { PlaySettingsPanel } from "@/client/game/play-settings-panel";
import { DEFAULT_PLAY_SETTINGS } from "@/client/game/play-storage";

beforeEach(() => {
  window.history.replaceState(null, "", "/en/charts/example/play");
});

function ControlledPanel({ previewCover }: { previewCover?: ReactNode }) {
  const [settings, setSettings] = useState({ ...DEFAULT_PLAY_SETTINGS, speed: 6, feedback: false });
  return <PlaySettingsPanel settings={settings} onChange={setSettings} previewCover={previewCover} />;
}

test("exposes only the selected category and switches natively with the keyboard", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<PlaySettingsPanel settings={DEFAULT_PLAY_SETTINGS} onChange={onChange} />);

  const timing = screen.getByRole("button", { name: "Timing", pressed: true });
  const audio = screen.getByRole("button", { name: "Audio", pressed: false });
  expect(screen.getByRole("region", { name: "Timing" })).toBeTruthy();
  expect(screen.getAllByRole("slider")).toHaveLength(4);
  expect(screen.queryByRole("slider", { name: "Music volume" })).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();

  timing.focus();
  await user.tab();
  expect(document.activeElement).toBe(audio);
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { pressed: true })).toBe(audio);
  expect(screen.getByRole("region", { name: "Audio" })).toBeTruthy();
  expect(screen.getAllByRole("slider")).toHaveLength(3);
  expect(screen.queryByRole("slider", { name: "Note speed" })).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Display" }));
  expect(screen.getByRole("region", { name: "Display" })).toBeTruthy();
  expect(screen.getAllByRole("slider")).toHaveLength(1);
  expect(screen.getByRole("checkbox")).toBeTruthy();
  expect(screen.queryByRole("slider", { name: "Music volume" })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

test("updates settings immediately, exposes units and descriptions, and keeps edits across categories", async () => {
  const user = userEvent.setup();
  render(<ControlledPanel />);

  const offset = screen.getByRole<HTMLInputElement>("slider", { name: "Audio offset" });
  fireEvent.change(offset, { target: { value: "-30" } });
  expect(offset.getAttribute("aria-valuetext")).toBe("-30 ms");
  expect(screen.getByRole<HTMLInputElement>("slider", { name: "Note speed" }).value).toBe("6");
  const judgmentA = screen.getByRole("slider", { name: "Judgment offset A", description: /A shifts the notes/ });
  expect(judgmentA.getAttribute("aria-valuetext")).toBe("0 fr");

  await user.click(screen.getByRole("button", { name: "Audio" }));
  const volume = screen.getByRole<HTMLInputElement>("slider", { name: "Music volume", description: "Sets the music volume." });
  expect(volume.getAttribute("aria-valuetext")).toBe("80%");
  fireEvent.change(volume, { target: { value: "35" } });
  expect(volume.getAttribute("aria-valuetext")).toBe("35%");

  await user.click(screen.getByRole("button", { name: "Timing" }));
  expect(screen.getByRole<HTMLInputElement>("slider", { name: "Audio offset" }).value).toBe("-30");
  await user.click(screen.getByRole("button", { name: "Audio" }));
  expect(screen.getByRole<HTMLInputElement>("slider", { name: "Music volume" }).value).toBe("35");
});

test("previews brightness, guide modes, and judgment feedback without a game run", async () => {
  const user = userEvent.setup();
  render(<ControlledPanel previewCover={<span data-testid="test-cover" />} />);
  expect(screen.queryByTestId("test-cover")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Display" }));

  const preview = screen.getByRole("figure", { name: "Appearance preview" });
  const coverLayer = screen.getByTestId("test-cover").parentElement;
  expect(coverLayer?.style.opacity).toBe("0.18");
  const brightness = screen.getByRole("slider", { name: "Background brightness" });
  fireEvent.change(brightness, { target: { value: "40" } });
  expect(brightness.getAttribute("aria-valuetext")).toBe("40%");
  expect(coverLayer?.style.opacity).toBe("0.4");

  const guides = screen.getByRole<HTMLSelectElement>("combobox", { name: "Guide lines" });
  expect(guides.value).toBe("simple");
  expect(preview.querySelector("[data-preview-part=ring]")).not.toBeNull();
  expect(preview.querySelector("[data-preview-part=markers]")).not.toBeNull();
  await user.selectOptions(guides, "noLine");
  expect(preview.querySelector("[data-preview-part=ring]")).toBeNull();
  expect(preview.querySelector("[data-preview-part=markers]")).not.toBeNull();
  await user.selectOptions(guides, "blind");
  expect(preview.querySelector("[data-preview-part=markers]")).toBeNull();

  const feedback = screen.getByRole<HTMLInputElement>("checkbox", { name: "Show judgment feedback" });
  expect(preview.querySelector("[data-preview-part=feedback]")).toBeNull();
  await user.click(feedback);
  expect(feedback.checked).toBe(true);
  expect(preview.querySelector("[data-preview-part=feedback]")).not.toBeNull();
});

test("restores all defaults in place without submitting a surrounding form", async () => {
  const user = userEvent.setup();
  let submits = 0;
  render(<form onSubmit={(event) => { event.preventDefault(); submits++; }}><ControlledPanel /></form>);
  expect(screen.getByText("Changes apply to the next run.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Display" }));
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Show judgment feedback" }).checked).toBe(false);

  await user.click(screen.getByRole("button", { name: "Restore defaults" }));
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Show judgment feedback" }).checked).toBe(true);
  await user.click(screen.getByRole("button", { name: "Timing" }));
  expect(screen.getByRole<HTMLInputElement>("slider", { name: "Note speed" }).value).toBe("4");
  expect(submits).toBe(0);
});

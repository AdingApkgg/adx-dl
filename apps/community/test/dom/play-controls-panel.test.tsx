import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { PlayControlsPanel } from "@/client/game/play-controls-panel";
import { DEFAULT_PLAY_CONTROLS } from "@/client/game/play-controls";
import type { GamepadReader, GamepadSample } from "@/client/game/wm/gamepad";

beforeEach(() => {
  window.history.replaceState(null, "", "/en/charts/example/play");
});

function ControlledPanel() {
  const [options, setOptions] = useState(DEFAULT_PLAY_CONTROLS);
  return <PlayControlsPanel options={options} onChange={setOptions} />;
}

function stubGamepads(getGamepads?: GamepadReader) {
  const original = Object.getOwnPropertyDescriptor(navigator, "getGamepads");
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: getGamepads });
  return () => {
    if (original) Object.defineProperty(navigator, "getGamepads", original);
    else Reflect.deleteProperty(navigator, "getGamepads");
  };
}

test("captures a physical key only after activation, rejects duplicates, and supports clearing", async () => {
  const user = userEvent.setup();
  let submitted = false;
  render(<form onSubmit={event => { event.preventDefault(); submitted = true; }}><ControlledPanel /></form>);
  const keyboard = within(screen.getByRole("group", { name: "Keyboard" }));
  const toggle = keyboard.getByRole<HTMLInputElement>("checkbox", { name: "Use custom keyboard mapping" });
  expect(toggle.checked).toBe(false);
  await user.click(toggle);
  expect(toggle.checked).toBe(true);
  const first = keyboard.getByRole("button", { name: "Lane 1: KeyW", pressed: false });
  first.focus();
  await user.keyboard("{Enter}");
  expect(first.getAttribute("aria-pressed")).toBe("true");
  expect(keyboard.getByRole("status").textContent).toContain("Press a key for lane 1");

  fireEvent.keyDown(first, { key: "e", code: "KeyE" });
  expect(keyboard.getByRole("status").textContent).toContain("already assigned to lane 2");
  fireEvent.keyDown(first, { key: "f", code: "KeyF", ctrlKey: true });
  fireEvent.keyDown(first, { key: "f", code: "KeyF", repeat: true });
  expect(first.getAttribute("aria-pressed")).toBe("true");
  fireEvent.keyDown(first, { key: "4", code: "Numpad4" });
  expect(keyboard.getByRole("button", { name: "Lane 1: Numpad4", pressed: false })).toBe(document.activeElement);
  expect(keyboard.getByRole("status").textContent).toContain("Lane 1: Numpad4");

  await user.click(keyboard.getByRole("button", { name: "Clear key for lane 1" }));
  expect(keyboard.getByRole("button", { name: "Lane 1: Unassigned" })).toBeTruthy();
  expect(submitted).toBe(false);
});

test("Space can be bound without reactivating the capture button on release", async () => {
  const user = userEvent.setup();
  render(<ControlledPanel />);
  const first = screen.getByRole("button", { name: "Lane 1: KeyW" });
  first.focus();
  await user.keyboard("[Space]");
  expect(first.getAttribute("aria-pressed")).toBe("true");
  await user.keyboard("[Space]");
  expect(screen.getByRole("button", { name: "Lane 1: Space", pressed: false })).toBe(first);
});

test("Escape cancels capture without reaching global pause and Tab moves focus out", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const keydown = vi.fn();
  window.addEventListener("keydown", keydown);
  try {
    render(<PlayControlsPanel options={DEFAULT_PLAY_CONTROLS} onChange={onChange} />);
    const button = screen.getByRole("button", { name: "Lane 1: KeyW" });
    await user.click(button);
    await user.keyboard("{Escape}");
    expect(keydown).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await user.click(button);
    await user.tab();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(document.activeElement).not.toBe(button);
    expect(onChange).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("keydown", keydown);
  }
});

test("selects browser slots and edits an eight-button gamepad mapping without losing a missing selection", async () => {
  const user = userEvent.setup();
  let pads: (GamepadSample | null)[] = [];
  const restore = stubGamepads(() => pads);
  try {
    render(<ControlledPanel />);
    const gamepad = within(screen.getByRole("group", { name: "Gamepad" }));
    const toggle = gamepad.getByRole<HTMLInputElement>("checkbox", { name: "Enable gamepad" });
    expect(toggle.checked).toBe(false);
    await user.click(toggle);
    expect(toggle.checked).toBe(true);
    expect(gamepad.getByRole("status").textContent).toContain("Press a button on your gamepad");
    pads = [null, {
      index: 4, id: "Example pad", connected: true, mapping: "standard",
      buttons: Array.from({ length: 10 }, () => ({ pressed: false })),
    }];
    act(() => { window.dispatchEvent(new Event("gamepadconnected")); });
    const device = gamepad.getByRole<HTMLSelectElement>("combobox", { name: "Gamepad device" });
    await user.selectOptions(device, "4");
    expect(device.selectedOptions[0].textContent).toContain("Example pad");
    const binding = gamepad.getByRole<HTMLSelectElement>("combobox", { name: "Lane 1" });
    expect(gamepad.getAllByRole("combobox")).toHaveLength(9);
    expect(within(binding).getByRole<HTMLOptionElement>("option", { name: "Button 1" }).disabled).toBe(true);
    await user.selectOptions(binding, "9");
    expect(binding.value).toBe("9");

    pads = [{ index: 2, id: "Other pad", connected: true, mapping: "", buttons: [] }];
    act(() => { window.dispatchEvent(new Event("gamepaddisconnected")); });
    expect(device.value).toBe("4");
    expect(device.selectedOptions[0].textContent).toContain("not visible");
    expect(gamepad.getByRole("status").textContent).toContain("Slot 4 (not visible)");
    expect(binding.value).toBe("9");
    await user.selectOptions(binding, "");
    expect(binding.value).toBe("");
    await user.selectOptions(device, "");
    expect(device.selectedOptions[0].textContent).toBe("All visible gamepads");
  } finally {
    restore();
  }
});

test("reports unsupported and denied browser access without assuming that hardware exists", () => {
  let restore = stubGamepads(undefined);
  try {
    const first = render(<ControlledPanel />);
    expect(within(screen.getByRole("group", { name: "Gamepad" })).getByRole("status").textContent).toContain("does not expose");
    first.unmount();
    restore();
    restore = stubGamepads(() => { throw new DOMException("Denied", "SecurityError"); });
    render(<ControlledPanel />);
    expect(within(screen.getByRole("group", { name: "Gamepad" })).getByRole("status").textContent).toContain("blocked access");
  } finally {
    restore();
  }
});

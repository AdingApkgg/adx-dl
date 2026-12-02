import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, test, vi } from "vitest";

import { m } from "@/paraglide/messages.js";
import { AppProviders } from "@/client/components/app-providers";
import { SettingsSheet } from "@/client/components/settings-sheet";

function renderSettings() {
  const view = render(
    <AppProviders>
      <MemoryRouter><SettingsSheet /></MemoryRouter>
    </AppProviders>
  );
  return { user: userEvent.setup(), unmount: view.unmount };
}

const html = document.documentElement;
const storedMotionKey = "adx-reduce-motion";
const motionQuery = "(prefers-reduced-motion: reduce)";

function mockSystemMotion(initiallyReduced: boolean) {
  const media = Object.assign(new window.EventTarget(), { matches: initiallyReduced, media: motionQuery });
  const queryList = Object.assign(media, {
    addListener: (listener: EventListener) => media.addEventListener("change", listener),
    removeListener: (listener: EventListener) => media.removeEventListener("change", listener),
  });
  const original = window.matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation(query =>
    query === motionQuery ? queryList as unknown as MediaQueryList : original(query)
  );
  return (matches: boolean) => act(() => {
    media.matches = matches;
    media.dispatchEvent(Object.assign(new window.Event("change"), { matches, media: motionQuery }));
  });
}

function expectMotion(mode: "on" | "off" | "system", reduced: boolean) {
  expect(html.dataset.motion).toBe(mode);
  expect(html.hasAttribute("data-reduced-motion")).toBe(reduced);
}

describe("页头的设置面板", () => {
  test("设置按钮打开侧边面板：明暗模式、强调色、动画三组，按钮都有中文名字", async () => {
    const { user } = renderSettings();
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: m.appearance_open() }));

    const dialog = screen.getByRole("dialog", { name: m.appearance_title() });
    for (const [group, option] of [
      [m.appearance_theme(), m.appearance_theme_dark()],
      [m.appearance_accent(), m.appearance_accent_violet()],
      [m.appearance_motion(), m.appearance_motion_off()],
    ]) {
      const buttons = within(within(dialog).getByRole("group", { name: group })).getAllByRole("button");
      expect(buttons.some((button) => button.textContent?.startsWith(option)), group).toBe(true);
    }
    expect(within(dialog).getByRole("button", { name: m.appearance_close() })).toBeTruthy();
  });

  test("选深色、紫色、减少动画：<html> 跟着变，设置存进 localStorage（键名和 web 一样）", async () => {
    const { user } = renderSettings();
    await user.click(screen.getByRole("button", { name: m.appearance_open() }));

    await user.click(screen.getByRole("button", { name: m.appearance_theme_dark() }));
    await user.click(screen.getByRole("button", { name: m.appearance_accent_violet() }));
    await user.click(screen.getByRole("button", { name: new RegExp(`^${m.appearance_motion_off()}`) }));

    expect(html.classList.contains("dark")).toBe(true);
    expect(html.dataset.accent).toBe("violet");
    expect(html.dataset.motion).toBe("off");
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(localStorage.getItem("astrodx-accent")).toBe("violet");
    expect(localStorage.getItem(storedMotionKey)).toBe("off");
  });

  test.each([
    { stored: "off", osReduced: false, mode: "off", reduced: true },
    { stored: "on", osReduced: true, mode: "on", reduced: false },
    { stored: "system", osReduced: true, mode: "system", reduced: true },
    { stored: "1", osReduced: false, mode: "off", reduced: true },
    { stored: "0", osReduced: true, mode: "system", reduced: true },
    { stored: "unknown", osReduced: false, mode: "system", reduced: false },
  ] as const)("保留已存的动效偏好 $stored（系统减少动效 $osReduced）", ({ stored, osReduced, mode, reduced }) => {
    localStorage.setItem(storedMotionKey, stored);
    mockSystemMotion(osReduced);

    renderSettings();

    expectMotion(mode, reduced);
  });

  test("外观菜单保存动效设置，重新挂载后保留，跟随系统时响应系统设置变化", async () => {
    const setSystemReduced = mockSystemMotion(true);
    const beforeReload = renderSettings();
    await beforeReload.user.click(screen.getByRole("button", { name: m.appearance_open() }));
    const motionOptions = within(screen.getByRole("group", { name: m.appearance_motion() }));
    expectMotion("system", true);

    await beforeReload.user.click(motionOptions.getByRole("button", { name: m.appearance_motion_on() }));
    expect(localStorage.getItem(storedMotionKey)).toBe("on");
    expectMotion("on", false);
    setSystemReduced(false);
    setSystemReduced(true);
    expectMotion("on", false);

    await beforeReload.user.click(motionOptions.getByRole("button", { name: m.appearance_motion_off() }));
    setSystemReduced(false);
    expect(localStorage.getItem(storedMotionKey)).toBe("off");
    expectMotion("off", true);

    beforeReload.unmount();
    html.removeAttribute("data-motion");
    html.removeAttribute("data-reduced-motion");
    const { user } = renderSettings();
    expectMotion("off", true);
    await user.click(screen.getByRole("button", { name: m.appearance_open() }));
    const restoredOptions = within(screen.getByRole("group", { name: m.appearance_motion() }));
    expect(restoredOptions.getByRole("button", { name: m.appearance_motion_off(), pressed: true })).toBeTruthy();

    await user.click(restoredOptions.getByRole("button", { name: m.appearance_motion_system() }));
    expect(localStorage.getItem(storedMotionKey)).toBe("system");
    expectMotion("system", false);
    setSystemReduced(true);
    expectMotion("system", true);
    setSystemReduced(false);
    expectMotion("system", false);
  });

  test("Esc 关上面板，焦点回到设置按钮", async () => {
    const { user } = renderSettings();
    const trigger = screen.getByRole("button", { name: m.appearance_open() });
    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

import { act, render, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { AppProviders } from "@/client/components/app-providers";
import { toast } from "@/client/components/ui/sonner";
import { m } from "@/paraglide/messages.js";

describe("全局提示（toast）", () => {
  test("根组件挂的 Toaster 显示成功提示；通知区域有中文名字", async () => {
    render(<AppProviders>{null}</AppProviders>);
    act(() => {
      toast.success(m.profile_saved());
    });

    const notifications = await screen.findByRole("list", { name: m.toast_region() });
    expect(within(notifications).getByText(m.profile_saved())).toBeTruthy();
  });

  test("重新挂载时不会重放旧的提示", async () => {
    const { unmount } = render(<AppProviders>{null}</AppProviders>);
    act(() => {
      toast.success(m.profile_saved());
    });
    await screen.findByRole("list", { name: m.toast_region() });
    unmount();
    render(<AppProviders>{null}</AppProviders>);
    expect(screen.queryByRole("list", { name: m.toast_region() })).toBeNull();
  });

  test("提示挂在弹层里也继承当前深色主题", async () => {
    localStorage.setItem("theme", "dark");
    const { container } = render(<AppProviders>{null}</AppProviders>);
    act(() => {
      toast.error(m.error_unknown());
    });
    const notifications = await screen.findByRole("list", { name: m.toast_region() });
    const portal = notifications.closest("[data-portal-node]");
    const provider = container.querySelector(".community-fluent-provider");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(portal && [...portal.classList].some(className => provider?.classList.contains(className))).toBe(true);
    expect(within(notifications).getAllByText(m.error_unknown())).toHaveLength(1);
  });
});

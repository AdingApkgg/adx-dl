import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";

import { MOTION_STORAGE_KEY, useMotionPreference } from "@/client/components/motion-preference";
import { MotionPreferenceProvider } from "@/client/components/motion-preference-provider";
import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/client/components/ui/sheet";
import { Toaster, toast } from "@/client/components/ui/sonner";

// Keep real Motion controls and Base UI's getAnimations()/finished handshake.
// Pause only the browser clock so the tests decide exactly when each animation ends.
const nativeAnimate = Element.prototype.animate;
beforeEach(() => {
  localStorage.setItem(MOTION_STORAGE_KEY, "on");
  vi.spyOn(Element.prototype, "animate").mockImplementation(function (this: Element, frames, timing) {
    const animation = nativeAnimate.call(this, frames, timing);
    animation.pause();
    return animation;
  });
});

function slot(name: string) {
  const element = document.querySelector(`[data-slot="${name}"]`);
  if (!element) throw new Error(`Missing ${name}`);
  return element;
}

function animation(element: Element, property: "opacity" | "transform", target: string) {
  const active = element.getAnimations().find(candidate => {
    const frames = (candidate.effect as KeyframeEffect | null)?.getKeyframes();
    return candidate.playState === "paused" && String(frames?.at(-1)?.[property]) === target;
  });
  if (!active) throw new Error(`Missing animation to ${property}: ${target}`);
  return active;
}

async function finish(...animations: Animation[]) {
  await act(async () => { for (const item of animations) item.finish(); });
}

async function nextFrame() {
  await act(async () => { await new Promise(requestAnimationFrame); });
}

function TestSheet({ open }: { open?: boolean }) {
  return <MotionPreferenceProvider><Sheet open={open}>
    <SheetTrigger>打开面板</SheetTrigger>
    <SheetContent side="bottom" closeLabel="关闭面板"><SheetTitle>测试面板</SheetTitle></SheetContent>
  </Sheet></MotionPreferenceProvider>;
}

function TestConfirmation() {
  const [open, setOpen] = useState(false);
  const [removed, setRemoved] = useState(false);
  return <MotionPreferenceProvider>
    <section id="list" aria-label="资源列表" tabIndex={-1}><button type="button">列表操作</button></section>
    {!removed && <button type="button" onClick={() => setOpen(true)}>打开确认</button>}
    <ConfirmationDialog open={open} onOpenChange={setOpen} title="确认删除" description="删除说明"
      confirmLabel="删除" cancelLabel="取消" fallbackFocus={() => document.getElementById("list")}
      onConfirm={() => { setRemoved(true); setOpen(false); }} />
  </MotionPreferenceProvider>;
}

function DisableMotion() {
  const { setMode } = useMotionPreference();
  return <button type="button" onClick={() => setMode("off")}>减少动效</button>;
}

test("Sheet 用真实弹层播放进出场，Escape 立即隐藏交互，退出后卸载并归还焦点", async () => {
  const user = userEvent.setup();
  render(<TestSheet />);
  const trigger = screen.getByRole("button", { name: "打开面板" });
  await user.click(trigger);
  const popup = screen.getByRole("dialog", { name: "测试面板" });
  const backdrop = slot("sheet-backdrop");
  await waitFor(() => expect(popup.contains(document.activeElement)).toBe(true));
  await finish(animation(popup, "transform", "none"), animation(backdrop, "opacity", "1"));

  await user.keyboard("{Escape}");
  const popupExit = animation(popup, "transform", "translateY(100%)");
  const backdropExit = animation(backdrop, "opacity", "0");
  expect(popup.getAttribute("aria-hidden")).toBe("true");
  expect(popup.hasAttribute("inert")).toBe(true);
  await finish(backdropExit);
  await nextFrame();
  expect(popup.isConnected).toBe(true);
  expect(backdrop.isConnected).toBe(true);
  await finish(popupExit);
  await waitFor(() => expect(popup.isConnected).toBe(false));
  expect(backdrop.isConnected).toBe(false);
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

test("受控 Sheet 退出中重新打开时，不让旧的完成回调卸载当前节点", async () => {
  const { rerender } = render(<TestSheet open />);
  const popup = screen.getByRole("dialog");
  expect(popup.getAnimations()).toHaveLength(0);
  rerender(<TestSheet open={false} />);
  const exit = animation(popup, "transform", "translateY(100%)");
  await nextFrame();
  rerender(<TestSheet open />);
  expect(exit.playState).toBe("idle");
  await finish(animation(popup, "transform", "none"), animation(slot("sheet-backdrop"), "opacity", "1"));
  await nextFrame();
  expect(screen.getByRole("dialog")).toBe(popup);
  await waitFor(() => expect(popup.contains(document.activeElement)).toBe(true));

  rerender(<TestSheet open={false} />);
  await finish(animation(popup, "transform", "translateY(100%)"), animation(slot("sheet-backdrop"), "opacity", "0"));
  await waitFor(() => expect(popup.isConnected).toBe(false));
});

test("确认框淡出期间不可交互；移除触发器后归还焦点到精确 fallback", async () => {
  const user = userEvent.setup();
  render(<TestConfirmation />);
  await user.click(screen.getByRole("button", { name: "打开确认" }));
  const popup = screen.getByRole("alertdialog");
  const backdrop = slot("confirmation-backdrop");
  await finish(animation(popup, "opacity", "1"), animation(backdrop, "opacity", "1"));
  await user.click(screen.getByRole("button", { name: "删除" }));
  await nextFrame();
  expect(popup.isConnected).toBe(true);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(popup.hasAttribute("inert")).toBe(true);
  await finish(animation(popup, "opacity", "0"), animation(backdrop, "opacity", "0"));
  await waitFor(() => expect(popup.isConnected).toBe(false));
  expect(backdrop.isConnected).toBe(false);
  await waitFor(() => expect(document.activeElement).toBe(document.getElementById("list")));
});

test("toast 保留 Kumo 的列表语义，淡出完成才移除，且不影响随后加入的通知", async () => {
  render(<MotionPreferenceProvider><Toaster containerAriaLabel="通知" /></MotionPreferenceProvider>);
  act(() => { toast.success("旧通知"); });
  const older = screen.getByRole("dialog", { name: "旧通知" });
  expect(older.tagName).toBe("LI");
  const list = screen.getByRole("list", { name: "通知" });
  expect(older.parentElement).toBe(list);
  expect(older.textContent).toContain("旧通知");
  await finish(animation(older, "opacity", "1"));
  act(() => { toast.dismiss(); toast.error("新通知"); });
  // Kumo announces high-priority toasts in a separate live region and exposes
  // their alertdialog to assistive tech only while focused.
  const newer = within(list).getByRole("alertdialog", { hidden: true });
  expect(newer.textContent).toContain("新通知");
  await nextFrame();
  expect(older.isConnected).toBe(true);
  await finish(animation(older, "opacity", "0"), animation(newer, "opacity", "1"));
  await waitFor(() => expect(older.isConnected).toBe(false));
  expect(newer.parentElement).toBe(list);
  act(() => { toast.dismiss(); });
  await finish(animation(newer, "opacity", "0"));
  await waitFor(() => expect(screen.queryByRole("list", { name: "通知" })).toBeNull());
});

test("退出途中减少动效会取消动画，弹层照常卸载，后续开关不创建动画", async () => {
  const user = userEvent.setup();
  render(<MotionPreferenceProvider><DisableMotion /><Sheet>
    <SheetTrigger>打开面板</SheetTrigger><SheetContent closeLabel="关闭面板"><SheetTitle>测试面板</SheetTitle></SheetContent>
  </Sheet></MotionPreferenceProvider>);
  const trigger = screen.getByRole("button", { name: "打开面板" });
  await user.click(trigger);
  const popup = screen.getByRole("dialog");
  await user.keyboard("{Escape}");
  const exit = animation(popup, "transform", "translateX(100%)");
  fireEvent.click(screen.getByText("减少动效"));
  expect(exit.playState).toBe("idle");
  expect(popup.style.transform).toBe("translateX(100%)");
  await waitFor(() => expect(popup.isConnected).toBe(false));
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  vi.mocked(Element.prototype.animate).mockClear();
  await user.click(trigger);
  const reopened = screen.getByRole("dialog");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(reopened.isConnected).toBe(false));
  expect(Element.prototype.animate).not.toHaveBeenCalled();
});

test.each(["off", "system"])("减少动效（%s）时确认框和通知照常挂载、卸载和恢复焦点", async mode => {
  localStorage.setItem(MOTION_STORAGE_KEY, mode);
  if (mode === "system") {
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, "matchMedia").mockImplementation(query => {
      const result = matchMedia(query);
      if (query === "(prefers-reduced-motion: reduce)") Object.defineProperty(result, "matches", { value: true });
      return result;
    });
  }
  const user = userEvent.setup();
  render(<><TestConfirmation /><MotionPreferenceProvider><Toaster containerAriaLabel="通知" /></MotionPreferenceProvider></>);
  const trigger = screen.getByRole("button", { name: "打开确认" });
  await user.click(trigger);
  const popup = screen.getByRole("alertdialog");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(popup.isConnected).toBe(false));
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  act(() => { toast.show("通知"); });
  const item = screen.getByRole("dialog", { name: "通知" });
  act(() => { toast.dismiss(); });
  await waitFor(() => expect(item.isConnected).toBe(false));
  expect(Element.prototype.animate).not.toHaveBeenCalled();
});

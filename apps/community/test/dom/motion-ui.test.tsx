import { motionTiming } from "@/client/lib/motion-timing";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider, StaticRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import { useMotionPreference } from "@/client/components/motion-preference";
import { MotionPreferenceProvider } from "@/client/components/motion-preference-provider";
import { MotionGroup, MotionSurface, MotionSuccess, RouteMotion } from "@/client/components/motion-ui";

// 只替换浏览器动画调度器；组件、列表 key、路由、偏好 Provider 和 DOM 都使用真实实现。
const animate = vi.fn((_frames: Keyframe[] | PropertyIndexedKeyframes | null, _options?: number | KeyframeAnimationOptions) => {
  const animation = {
    playState: "running",
    pending: false,
    cancel: vi.fn(() => {
      animation.playState = "idle";
      const handle = animation as unknown as Animation;
      handle.oncancel?.call(handle, new Event("cancel") as AnimationPlaybackEvent);
    }),
    finish: vi.fn(() => {
      animation.playState = "finished";
      const handle = animation as unknown as Animation;
      handle.onfinish?.call(handle, new Event("finish") as AnimationPlaybackEvent);
    }),
    persist: vi.fn(),
  };
  return animation as unknown as Animation;
});
beforeEach(() => {
  animate.mockClear();
  vi.spyOn(Element.prototype, "animate").mockImplementation(animate);
});

function Preferences() {
  const { setMode } = useMotionPreference();
  return <><button type="button" onClick={() => setMode("off")}>Disable motion</button><button type="button" onClick={() => setMode("on")}>Enable motion</button></>;
}
function Editor() {
  const [privateVisible, setPrivateVisible] = useState(true);
  return <><button type="button" onClick={() => setPrivateVisible(false)}>Revoke access</button>{privateVisible ? <label>Private draft<input defaultValue="Original" /></label> : null}</>;
}
function SaveFeedback() {
  const [saved, setSaved] = useState(false);
  return <><button type="button" onClick={() => setSaved(true)}>Save</button>{saved && <MotionSuccess />}</>;
}
function editorRouter(provider = true) {
  const content = <><Preferences /><RouteMotion><Editor /></RouteMotion></>;
  const router = createMemoryRouter([{ path: "*", element: provider ? <MotionPreferenceProvider>{content}</MotionPreferenceProvider> : content }], { initialEntries: ["/draft"] });
  render(<RouterProvider router={router} />);
  return router;
}

test("SSR exposes the real content and preserves list/Card semantics without an initial hidden state", () => {
  const html = renderToString(<MotionGroup as="ul"><MotionSurface key="one" as="li"><h2>Readable chart</h2></MotionSurface><MotionSurface key="two" as="li">Second chart</MotionSurface></MotionGroup>);
  const parent = document.createElement("div"); parent.innerHTML = html;
  expect(parent.querySelector("ul")?.children.length).toBe(2);
  expect([...parent.querySelector("ul")!.children].map(child => child.tagName)).toEqual(["LI", "LI"]);
  expect(parent.textContent).toContain("Readable chart");
  expect(parent.querySelector('[style*="opacity:0"], [hidden], [tabindex]')).toBeNull();
  const card = renderToString(<MotionSurface as="card">Login form remains visible</MotionSurface>);
  expect(card).toContain('data-slot="card"'); expect(card).toContain("Login form remains visible");
  const route = renderToString(<StaticRouter location="/draft"><RouteMotion><Editor /></RouteMotion></StaticRouter>);
  expect(route).toContain('data-community-motion="route"'); expect(route).toContain("Private draft");
});

test("query/hash changes keep the input, focus and route instance; only pathname changes enter", async () => {
  localStorage.setItem("adx-reduce-motion", "on");
  const router = editorRouter(), input = screen.getByRole("textbox", { name: "Private draft" }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: "Unsaved edits" } }); input.focus();
  const route = document.querySelector('[data-community-motion="route"]');
  await act(async () => { await router.navigate("/draft?sort=new#notes"); });
  expect(animate).not.toHaveBeenCalled();
  await act(async () => { await router.navigate("/another-draft?sort=new"); });
  expect(animate).toHaveBeenCalledTimes(1);
  const [frames, timing] = animate.mock.calls[0]!;
  expect(frames).toEqual({ opacity: [0.92, 1] });
  expect(timing).toMatchObject({ duration: motionTiming.normal, easing: "cubic-bezier(0.2, 0, 0, 1)" });
  expect(document.querySelector('[data-community-motion="route"]')).toBe(route);
  expect(screen.getByRole("textbox", { name: "Private draft" })).toBe(input);
  expect(input.value).toBe("Unsaved edits"); expect(document.activeElement).toBe(input);
});

test("turning motion off cancels an in-flight entry and prevents subsequent entries", async () => {
  localStorage.setItem("adx-reduce-motion", "on");
  const router = editorRouter();
  await act(async () => { await router.navigate("/another-draft"); });
  expect(animate).toHaveBeenCalledTimes(1);
  const controls = animate.mock.results[0]!.value;
  fireEvent.click(screen.getByRole("button", { name: "Disable motion" }));
  expect(controls.cancel).toHaveBeenCalledTimes(1);
  await act(async () => { await router.navigate("/third-draft"); });
  expect(animate).toHaveBeenCalledTimes(1);
});

test("unmounting releases the route animation without applying its frames", async () => {
  localStorage.setItem("adx-reduce-motion", "on");
  const router = editorRouter();
  await act(async () => { await router.navigate("/another-draft"); });
  expect(animate).toHaveBeenCalledTimes(1);
  const controls = animate.mock.results[0]!.value;
  cleanup();
  expect(controls.cancel).toHaveBeenCalledTimes(1);
});

test("the boot-script off preference blocks entry before the Provider has synchronized", async () => {
  document.documentElement.dataset.motion = "off";
  const router = editorRouter(false);
  await act(async () => { await router.navigate("/another-draft"); });
  expect(animate).not.toHaveBeenCalled();
});

test("access revocation removes private content immediately during an entry", async () => {
  localStorage.setItem("adx-reduce-motion", "on");
  const router = editorRouter();
  await act(async () => { await router.navigate("/another-draft"); });
  expect(animate).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Revoke access" }));
  expect(screen.queryByRole("textbox", { name: "Private draft" })).toBeNull();
  expect(document.body.textContent).not.toContain("Private draft");
});

test("reordering a long keyed group retains the edited DOM node and direct list items", () => {
  const ids = Array.from({ length: 30 }, (_, index) => String(index));
  const list = (order: string[]) => <MotionGroup as="ul">{order.map(id => <MotionSurface key={id} as="li"><input aria-label={`Chart ${id}`} defaultValue={id} /></MotionSurface>)}</MotionGroup>;
  const view = render(list(ids)), input = screen.getByRole("textbox", { name: "Chart 0" }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: "Edited" } }); input.focus();
  view.rerender(list([...ids].reverse()));
  expect(screen.getByRole("textbox", { name: "Chart 0" })).toBe(input); expect(input.value).toBe("Edited");
  expect([...view.container.querySelector("ul")!.children].every(child => child.tagName === "LI")).toBe(true);
  expect(animate).not.toHaveBeenCalled();
});

test("interrupting an entry and navigating to an anchored page show the latest content immediately", async () => {
  localStorage.setItem("adx-reduce-motion", "on");
  const router = editorRouter();
  await act(async () => { await router.navigate("/second"); });
  expect(animate).toHaveBeenCalledTimes(1);
  const entry = animate.mock.results[0]!.value;
  await act(async () => { await router.navigate("/third"); });
  expect(entry.cancel).toHaveBeenCalledTimes(1);
  await act(async () => { await router.navigate("/fourth#anchor"); });
  expect(animate).toHaveBeenCalledTimes(1);
});

test("navigating to an anchor on the active route settles its entry", async () => {
  localStorage.setItem("adx-reduce-motion", "on");
  const router = editorRouter();
  await act(async () => { await router.navigate("/second"); });
  const entry = animate.mock.results[0]!.value;
  await act(async () => { await router.navigate("/second#notes"); });
  expect(entry.cancel).toHaveBeenCalledTimes(1);
  expect(animate).toHaveBeenCalledTimes(1);
});

test("a completed route entry allows the next path to enter", async () => {
  localStorage.setItem("adx-reduce-motion", "on");
  const router = editorRouter();
  await act(async () => { await router.navigate("/second"); });
  await act(async () => { animate.mock.results[0]!.value.finish(); });
  expect(document.querySelector<HTMLElement>('[data-community-motion="route"]')?.style.opacity).toBe("");
  await act(async () => { await router.navigate("/third"); });
  expect(animate).toHaveBeenCalledTimes(2);
});

test("backgrounding cancels entry without replaying it when the page returns", async () => {
  let visibility: DocumentVisibilityState = "visible";
  const spy = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  try {
    localStorage.setItem("adx-reduce-motion", "on");
    const router = editorRouter();
    await act(async () => { await router.navigate("/second"); });
    expect(animate).toHaveBeenCalledTimes(1);
    const entry = animate.mock.results[0]!.value;
    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    expect(entry.cancel).toHaveBeenCalledTimes(1);
    act(() => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    expect(animate).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();
    spy.mockRestore();
  }
});

test("disabled success feedback uses a static decorative icon", () => {
  document.documentElement.dataset.motion = "off";
  localStorage.setItem("adx-reduce-motion", "off");
  const view = render(<MotionPreferenceProvider><MotionSuccess /></MotionPreferenceProvider>);
  expect(view.container.querySelector('[data-slot="success-icon"] path')).not.toBeNull();
  expect(view.container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  expect(view.container.querySelector('[style*="opacity:0"]')).toBeNull();
});


test("system preference changes settle an active entry, while explicit on overrides the OS", async () => {
  const listeners = new Set<() => void>();
  const media = { matches: false, media: "(prefers-reduced-motion: reduce)",
    addEventListener: (_type: string, listener: () => void) => { listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
    addListener: (listener: () => void) => { listeners.add(listener); },
    removeListener: (listener: () => void) => { listeners.delete(listener); },
  };
  const original = window.matchMedia.bind(window);
  const spy = vi.spyOn(window, "matchMedia").mockImplementation(query => query === media.media ? media as unknown as MediaQueryList : original(query));
  try {
    const router = editorRouter();
    await act(async () => { await router.navigate("/another-draft"); });
    expect(animate).toHaveBeenCalledTimes(1);
    const controls = animate.mock.results[0]!.value;
    act(() => { media.matches = true; for (const notify of listeners) notify(); });
    expect(controls.cancel).toHaveBeenCalledTimes(1);
    await act(async () => { await router.navigate("/third-draft"); });
    expect(animate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Enable motion" }));
    await act(async () => { await router.navigate("/fourth-draft"); });
    expect(animate).toHaveBeenCalledTimes(2);
  } finally { cleanup(); spy.mockRestore(); }
});

test("success feedback stays on the original mark when preferences change", () => {
  localStorage.setItem("adx-reduce-motion", "on");
  const view = render(<MotionPreferenceProvider><Preferences /><SaveFeedback /></MotionPreferenceProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(animate).toHaveBeenCalledTimes(1);
  const mark = view.container.querySelector('[data-slot="success-icon"]');
  expect(mark).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Disable motion" }));
  expect(animate.mock.results[0]!.value.cancel).toHaveBeenCalledTimes(1);
  expect(view.container.querySelector('[data-slot="success-icon"]')).toBe(mark);
  fireEvent.click(screen.getByRole("button", { name: "Enable motion" }));
  expect(view.container.querySelector('[data-slot="success-icon"]')).toBe(mark);
  expect(animate).toHaveBeenCalledTimes(1);
});


test("the DOM animation harness preserves an explicitly observed cancellation rejection", async () => {
  vi.mocked(Element.prototype.animate).mockRestore();
  const element = document.createElement("div");
  const animation = element.animate({ opacity: [0.9, 1] }, { duration: 1000 });
  const finished = animation.finished;
  animation.cancel();
  await expect(finished).rejects.toMatchObject({ name: "AbortError" });
});

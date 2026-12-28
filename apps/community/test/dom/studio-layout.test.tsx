import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { StudioDivider, StudioPresets, usePreviewSplit, useStudioLayout } from "@/client/components/studio-layout";
import { m } from "@/paraglide/messages.js";

function Workspace() {
  const layout = useStudioLayout();
  const preview = usePreviewSplit(layout, "pad");
  return <div ref={layout.workspace}>
    <div id="editor" />
    {layout.compact
      ? <>
        {!layout.watch && preview.max > preview.min && <StudioDivider
          mode={layout.landscape ? "landscape" : "portrait"} layout={preview} paneId="editor" />}
        <button type="button" onClick={() => layout.setWatch(!layout.watch)}>{layout.watch ? "back" : "watch"}</button>
      </>
      : <>
        <StudioDivider layout={layout} paneId="editor" />
        <StudioPresets layout={layout} />
      </>}
  </div>;
}

const key = "inote.studio.editorWidth";
const heightKey = "inote.studio.previewHeight";
const landscapeKey = "inote.studio.landscapePreviewWidth";
const grip = () => screen.getByRole("separator", { name: m.studio_height() });
const height = () => Number(grip().getAttribute("aria-valuenow"));
const split = () => screen.getByRole("separator", { name: m.studio_split() });
const ratio = () => Number(split().getAttribute("aria-valuenow"));
function setup() {
  let resize: (width: number, height?: number) => void;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) {
      resize = (width, height = 632) => callback([{ contentRect: { width, height } } as ResizeObserverEntry], this as ResizeObserver);
    }
    observe() { resize(1224); }
    disconnect() {}
    unobserve() {}
  });
  const result = render(<Workspace />);
  return { ...result, setWidth: (width: number, height?: number) => act(() => resize(width, height)) };
}

function viewport(width: number, height: number) {
  vi.stubGlobal("innerWidth", width);
  vi.stubGlobal("innerHeight", height);
  fireEvent(window, new Event("resize"));
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(key);
  localStorage.removeItem(heightKey);
  localStorage.removeItem(landscapeKey);
  vi.unstubAllGlobals();
});

test("studio width is keyboard-adjustable, bounded by each pane and restored after a phone rotation", () => {
  localStorage.setItem(key, "invalid");
  const { setWidth, unmount } = setup();
  expect(ratio()).toBe(50);
  fireEvent.keyDown(split(), { key: "ArrowLeft", shiftKey: true });
  expect(ratio()).toBe(40);
  fireEvent.keyDown(split(), { key: "ArrowRight" });
  expect(ratio()).toBe(42);
  fireEvent.keyDown(split(), { key: "End" });
  expect(ratio()).toBe(72);
  fireEvent.click(screen.getByRole("button", { name: m.studio_wide_player() }));
  expect(ratio()).toBe(36);
  setWidth(770);
  expect(ratio()).toBe(42);
  setWidth(360);
  expect(screen.queryByRole("separator", { name: m.studio_split() })).toBeNull();
  expect(grip().getAttribute("aria-orientation")).toBe("horizontal");
  fireEvent.click(screen.getByRole("button", { name: "watch" }));
  expect(screen.getByRole("button", { name: "back" })).toBeTruthy();
  expect(screen.queryByRole("separator")).toBeNull();
  setWidth(1224);
  expect(ratio()).toBe(36);
  setWidth(360);
  expect(screen.getByRole("button", { name: "watch" })).toBeTruthy();
  unmount();
  setup();
  expect(ratio()).toBe(36);
  fireEvent.keyDown(split(), { key: "Enter" });
  expect(ratio()).toBe(50);
  fireEvent.click(screen.getByRole("button", { name: m.studio_wide_editor() }));
  expect(ratio()).toBe(64);
  fireEvent.doubleClick(split());
  expect(ratio()).toBe(50);
});

test("vertical drag commits a share on release, restores it on remount and keeps desktop width separate", () => {
  localStorage.setItem(key, "64");
  localStorage.setItem(heightKey, "not-a-ratio");
  const { setWidth, unmount } = setup();
  setWidth(374, 632);
  const handle = grip();
  const pointer = { pointerId: 3, isPrimary: true, button: 0, pointerType: "touch" };
  handle.setPointerCapture = vi.fn();
  expect(height()).toBe(28);
  fireEvent.pointerDown(handle, { ...pointer, clientY: 245 });
  fireEvent.pointerMove(handle, { ...pointer, clientY: 305 });
  expect(height()).toBe(38);
  expect(handle.dataset.dragging).toBe("true");
  expect(localStorage.getItem(heightKey)).toBe("not-a-ratio");
  fireEvent.pointerUp(handle, { ...pointer, clientY: 305 });
  expect(localStorage.getItem(heightKey)).toBe("38");
  expect(handle.dataset.dragging).toBe("false");

  fireEvent.pointerDown(handle, { ...pointer, clientY: 305 });
  fireEvent.pointerMove(handle, { ...pointer, clientY: 215 });
  expect(height()).toBe(23);
  fireEvent.pointerCancel(handle, pointer);
  expect(height()).toBe(38);
  setWidth(304, 400);
  expect(height()).toBeLessThan(38);
  // A tap and a cancelled drag on a constrained screen must not save its limit.
  fireEvent.pointerDown(handle, { ...pointer, clientY: 220 });
  fireEvent.pointerUp(handle, { ...pointer, clientY: 219 });
  fireEvent.pointerDown(handle, { ...pointer, clientY: 220 });
  fireEvent.pointerMove(handle, { ...pointer, clientY: 200 });
  fireEvent.lostPointerCapture(handle, pointer);
  setWidth(374, 632);
  expect(height()).toBe(38);
  expect(localStorage.getItem(heightKey)).toBe("38");
  setWidth(1224);
  expect(ratio()).toBe(64);
  expect(localStorage.getItem(key)).toBe("64");
  unmount();
  setup().setWidth(374, 732);
  expect(height()).toBe(38);
  grip().setPointerCapture = vi.fn();
  for (const y of [347, 349]) {
    fireEvent.pointerDown(grip(), { ...pointer, clientX: 164, clientY: y });
    fireEvent.pointerUp(grip(), { ...pointer, clientX: 164, clientY: y });
  }
  expect(height()).toBe(26); // 182 px of the available 700 px after allowing for playback controls.
  expect(localStorage.getItem(heightKey)).toBeNull();
});

test("phone split is adjustable and bounded even when browser storage is blocked", () => {
  const denied = () => { throw new Error("storage blocked"); };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied);
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(denied);
  const { setWidth } = setup();
  setWidth(374);
  fireEvent.keyDown(grip(), { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(grip(), { key: "ArrowUp" });
  fireEvent.keyDown(grip(), { key: "ArrowRight" });
  expect(height()).toBe(36);
  fireEvent.keyDown(grip(), { key: "Home" });
  expect(height()).toBe(Number(grip().getAttribute("aria-valuemin")));
  fireEvent.keyDown(grip(), { key: "End" });
  expect(height()).toBe(Number(grip().getAttribute("aria-valuemax")));
  fireEvent.keyDown(grip(), { key: "Enter" });
  expect(height()).toBe(28);
});

test("landscape drag grows the right pane to the left and remembers only the released width across rotations", () => {
  localStorage.setItem(key, "62");
  localStorage.setItem(landscapeKey, "invalid");
  const { setWidth, unmount } = setup();
  viewport(390, 844);
  setWidth(374, 632);
  fireEvent.keyDown(grip(), { key: "ArrowDown" });
  expect(height()).toBe(30);
  viewport(848, 406);
  setWidth(832, 288);
  const handle = split();
  const pointer = { pointerId: 5, isPrimary: true, button: 0, pointerType: "touch" };
  handle.setPointerCapture = vi.fn();
  expect(handle.getAttribute("aria-orientation")).toBe("vertical");
  const initial = ratio();
  fireEvent.pointerDown(handle, { ...pointer, clientX: 540, clientY: 195 });
  fireEvent.pointerMove(handle, { ...pointer, clientX: 492, clientY: 217 });
  expect(ratio()).toBeCloseTo(initial + 6);
  expect(localStorage.getItem(landscapeKey)).toBe("invalid");
  fireEvent.pointerUp(handle, { ...pointer, clientX: 492, clientY: 217 });
  const saved = ratio();
  expect(localStorage.getItem(landscapeKey)).toBe(String(saved));
  expect(handle.getAttribute("aria-valuetext")).toBe(m.studio_split_value({ left: String(100 - saved), right: String(saved) }));

  fireEvent.pointerDown(handle, { ...pointer, clientX: 492 });
  fireEvent.pointerMove(handle, { ...pointer, clientX: 540 });
  expect(ratio()).toBe(initial);
  viewport(390, 844);
  setWidth(374, 632);
  expect(height()).toBe(30);
  viewport(568, 320);
  setWidth(552, 202);
  expect(ratio()).toBeLessThan(saved);
  expect(Number(split().getAttribute("aria-valuemax"))).toBeGreaterThan(Number(split().getAttribute("aria-valuemin")));
  expect(localStorage.getItem(landscapeKey)).toBe(String(saved));
  viewport(848, 406);
  setWidth(832, 288);
  expect(ratio()).toBe(saved);
  unmount();

  const restored = setup();
  restored.setWidth(832, 288);
  expect(ratio()).toBe(saved);
  fireEvent.keyDown(split(), { key: "ArrowRight" });
  fireEvent.keyDown(split(), { key: "ArrowUp" });
  expect(ratio()).toBeCloseTo(saved - 2);
  fireEvent.keyDown(split(), { key: "ArrowLeft" });
  expect(ratio()).toBe(saved);
  fireEvent.keyDown(split(), { key: "Enter" });
  expect(ratio()).toBe(initial);
  expect(localStorage.getItem(landscapeKey)).toBeNull();
  expect(localStorage.getItem(heightKey)).toBe("30");
  viewport(1280, 844);
  restored.setWidth(1224);
  expect(ratio()).toBe(62);
  expect(localStorage.getItem(key)).toBe("62");
});

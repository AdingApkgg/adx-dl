import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { StudioDivider, StudioPresets, useStudioLayout } from "@/client/components/studio-layout";
import { m } from "@/paraglide/messages.js";

function Workspace() {
  const layout = useStudioLayout();
  return <div ref={layout.workspace}>
    <div id="editor" />
    {layout.compact
      ? <button type="button" onClick={() => layout.setWatch(!layout.watch)}>{layout.watch ? "back" : "watch"}</button>
      : <>
        <StudioDivider layout={layout} editorId="editor" />
        <StudioPresets layout={layout} />
      </>}
  </div>;
}

const key = "inote.studio.editorWidth";
const split = () => screen.getByRole("separator", { name: m.studio_split() });
const ratio = () => Number(split().getAttribute("aria-valuenow"));
function setup() {
  let resize: (width: number) => void;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) {
      resize = width => callback([{ contentRect: { width } } as ResizeObserverEntry], this as ResizeObserver);
    }
    observe() { resize(1224); }
    disconnect() {}
    unobserve() {}
  });
  const result = render(<Workspace />);
  return { ...result, setWidth: (value: number) => act(() => resize(value)) };
}

afterEach(() => {
  localStorage.removeItem(key);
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
  expect(screen.queryByRole("separator")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "watch" }));
  expect(screen.getByRole("button", { name: "back" })).toBeTruthy();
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

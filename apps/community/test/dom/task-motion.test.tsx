import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { expect, test, vi } from "vitest";
import { MOTION_STORAGE_KEY, useMotionPreference } from "@/client/components/motion-preference";
import { MotionPreferenceProvider } from "@/client/components/motion-preference-provider";
import { ProgressBar } from "@/client/components/ui/progress";
import Dash, { type loader as dashLoader } from "@/client/routes/dash";
import { m } from "@/paraglide/messages.js";
import { makeQueryClient } from "@/shared/query-client";

function MotionToggle() {
  const { mode, setMode } = useMotionPreference();
  return <button type="button" onClick={() => setMode(mode === "on" ? "off" : "on")}>Toggle motion</button>;
}

// Observe the native boundary without replacing Motion or the animation it creates.
function observeAnimations() {
  const animate = vi.spyOn(Element.prototype, "animate");
  return (target: Element | null) => animate.mock.contexts.flatMap((element, index) =>
    element === target ? [animate.mock.results[index]!.value as Animation] : []);
}

function progress(value?: number, indeterminateMotion?: boolean) {
  return <MotionPreferenceProvider><MotionToggle /><ProgressBar aria-label="Transfer" min={10} max={30} value={value} indeterminateMotion={indeterminateMotion} /></MotionPreferenceProvider>;
}

function indicator() {
  return screen.getByRole("progressbar", { name: "Transfer" }).querySelector<HTMLDivElement>(".community-kumo-progress-indicator")!;
}

function toggleMotion() {
  fireEvent.click(screen.getByRole("button", { name: "Toggle motion" }));
}

test("indeterminate progress uses one loop, settles when motion is off, and cancels on unmount", () => {
  localStorage.setItem(MOTION_STORAGE_KEY, "on");
  const animations = observeAnimations();
  const view = render(progress());
  const bar = screen.getByRole("progressbar", { name: "Transfer" });
  const fill = indicator();
  expect(bar.getAttribute("aria-valuenow")).toBeNull();
  expect(bar.hasAttribute("data-indeterminate")).toBe(true);
  expect(animations(fill)).toHaveLength(1);
  const [loop] = animations(fill);
  expect(loop!.effect?.getTiming()).toMatchObject({ duration: 1400, iterations: Infinity });
  expect((loop!.effect as KeyframeEffect).getKeyframes().map(frame => frame.transform)).toEqual(["translateX(-100%)", "translateX(304%)"]);

  toggleMotion();
  expect(loop!.playState).toBe("idle");
  expect(fill.style.transform).toBe("");
  expect(bar.getAttribute("data-motion-active")).toBe("false");
  expect(bar.getAttribute("aria-valuenow")).toBeNull();
  toggleMotion();
  expect(animations(fill)).toHaveLength(2);
  const resumed = animations(fill)[1]!;
  view.rerender(progress(undefined, false));
  expect(resumed.playState).toBe("idle");
  expect(animations(fill)).toHaveLength(2);
  view.rerender(progress());
  expect(animations(fill)).toHaveLength(3);
  view.rerender(progress(20));
  expect(animations(fill)[2]!.playState).toBe("idle");
  expect(fill.style.width).toBe("50%");
  expect(animations(fill)).toHaveLength(3);
  view.rerender(progress());
  view.rerender(progress());
  expect(animations(fill)).toHaveLength(4);
  view.unmount();
  expect(animations(fill)[3]!.playState).toBe("idle");
});

test("determinate progress animates between Kumo widths, then settles to the current clamped value", () => {
  localStorage.setItem(MOTION_STORAGE_KEY, "on");
  const animations = observeAnimations();
  const view = render(progress(15));
  const bar = screen.getByRole("progressbar", { name: "Transfer" });
  const fill = indicator();
  expect(fill.style.width).toBe("25%");
  expect(bar.getAttribute("aria-valuemin")).toBe("10");
  expect(bar.getAttribute("aria-valuemax")).toBe("30");
  expect(animations(fill)).toHaveLength(0);

  view.rerender(progress(25));
  expect(bar.getAttribute("aria-valuenow")).toBe("25");
  expect(bar.getAttribute("aria-valuetext")).toBe("75%");
  expect(animations(fill)).toHaveLength(1);
  const [width] = animations(fill);
  expect(width!.effect?.getTiming()).toMatchObject({ duration: 150, iterations: 1 });
  expect((width!.effect as KeyframeEffect).getKeyframes().map(frame => frame.width)).toEqual(["25%", "75%"]);

  toggleMotion();
  expect(width!.playState).toBe("idle");
  expect(fill.style.width).toBe("75%");
  view.rerender(progress(35));
  expect(bar.getAttribute("aria-valuenow")).toBe("30");
  expect(bar.hasAttribute("data-complete")).toBe(true);
  expect(fill.style.width).toBe("100%");
  toggleMotion();
  expect(animations(fill)).toHaveLength(1);
});

function DashboardFixture() {
  return <Dash loaderData={useLoaderData<typeof dashLoader>()} params={{}} matches={[] as never} />;
}

test("dashboard refresh only rotates while revalidating and motion is allowed", async () => {
  localStorage.setItem(MOTION_STORAGE_KEY, "on");
  const animations = observeAnimations();
  const identity = { publicId: "123", status: "active", isAdmin: true };
  const client = makeQueryClient();
  client.setQueryData(["me"], identity);
  const refresh = Promise.withResolvers<typeof identity>();
  const router = createMemoryRouter([{
    id: "dash",
    path: "/dash",
    loader: () => refresh.promise,
    Component: DashboardFixture,
    children: [{ index: true, element: <p>Dashboard overview</p> }],
  }], { initialEntries: ["/dash"], hydrationData: { loaderData: { dash: identity } } });
  render(<MotionPreferenceProvider><MotionToggle /><QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider></MotionPreferenceProvider>);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: m.dash_refresh() });
  const icon = button.querySelector("svg");
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  expect(animations(icon)).toHaveLength(0);
  fireEvent.click(button);
  expect(screen.getByRole("button", { name: m.dash_refreshing() })).toBe(button);
  expect(button.disabled || button.getAttribute("aria-disabled") === "true").toBe(true);
  const content = screen.getByText("Dashboard overview").parentElement;
  expect(content?.getAttribute("aria-busy")).toBe("true");
  expect(animations(icon)).toHaveLength(1);
  const [rotation] = animations(icon);
  expect(rotation!.effect?.getTiming()).toMatchObject({ duration: 1000, iterations: Infinity, easing: "linear" });
  expect((rotation!.effect as KeyframeEffect).getKeyframes().map(frame => frame.rotate)).toEqual(["0turn", "1turn"]);
  toggleMotion();
  expect(rotation!.playState).toBe("idle");
  expect(content?.getAttribute("aria-busy")).toBe("true");
  toggleMotion();
  expect(animations(icon)).toHaveLength(2);
  await act(async () => { refresh.resolve(identity); });
  expect(animations(icon)[1]!.playState).toBe("idle");
  expect(screen.getByRole("button", { name: m.dash_refresh() })).toBe(button);
  expect(content?.getAttribute("aria-busy")).toBe("false");
});

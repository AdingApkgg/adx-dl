import { Nav } from "@fluentui/react-components";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { ErrorCard } from "@/client/components/error-card";
import { RouteFeedback } from "@/client/components/route-feedback";
import { NavigationItem, NavigationLink } from "@/client/components/ui/navigation-link";
import { m } from "@/paraglide/messages.js";

afterEach(() => vi.unstubAllGlobals());

function fixture(dialog = false) {
  let resolve!: (value: null) => void;
  const deferred = new Promise<null>(done => { resolve = done; });
  const router = createMemoryRouter([{ element: <RouteFeedback>
    <nav>
      <NavigationLink to="/editor" trackCurrent end>Editor tab</NavigationLink>
      <NavigationLink to="/next" trackCurrent end>Next</NavigationLink>
      <NavigationLink to="/next?sort=asc">Other query</NavigationLink>
    </nav>
    <Nav selectedValue=""><NavigationItem to="/next" value="next" icon={<span />}>Next in rail</NavigationItem></Nav>
    <button type="button">Global action</button>
    {dialog ? <section role="dialog" aria-modal="true"><input aria-label="Dialog input" /></section> : null}
    <div id="main-content" tabIndex={-1}><Outlet /></div>
  </RouteFeedback>, children: [
    { path: "/editor", element: <main><h1>Editor</h1><input aria-label="Draft" defaultValue="Unsaved" /></main> },
    { path: "/next", loader: () => deferred, element: <main><h1>Next page</h1></main> },
    { path: "/other", element: <main><h1>Other page</h1><input aria-label="Other draft" /></main> },
  ] }], { initialEntries: ["/editor"] });
  render(<RouterProvider router={router} />); return { router, resolve };
}
test("a slow loader shows indeterminate progress while retaining the old form, then focuses committed content", async () => {
  const { resolve } = fixture(), input = screen.getByRole("textbox", { name: "Draft" }) as HTMLInputElement;
  const target = screen.getByRole("link", { name: "Next" });
  const railTarget = screen.getByText("Next in rail").closest("a");
  const previous = screen.getByRole("link", { name: "Editor tab" });
  fireEvent.change(input, { target: { value: "Local draft remains" } }); fireEvent.click(target);
  await screen.findByRole("progressbar"); expect(screen.getByRole("textbox", { name: "Draft" })).toBe(input); expect(input.value).toBe("Local draft remains");
  expect(target.getAttribute("data-route-pending")).toBe("true");
  expect(railTarget?.getAttribute("data-route-pending")).toBe("true");
  expect(screen.getByRole("link", { name: "Other query" }).hasAttribute("data-route-pending")).toBe(false);
  expect(previous.getAttribute("aria-current")).toBe("page");
  expect(target.hasAttribute("aria-current")).toBe(false);
  await act(async () => { resolve(null); }); await screen.findByRole("heading", { name: "Next page" });
  await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull()); await waitFor(() => expect(document.activeElement).toBe(document.getElementById("main-content")));
  expect(target.hasAttribute("data-route-pending")).toBe(false);
  expect(target.getAttribute("aria-current")).toBe("page");
});
test("a fast loader does not flash progress or announce a loading message", async () => {
  const { resolve } = fixture();
  fireEvent.click(screen.getByRole("link", { name: "Next" }));
  expect(screen.getByRole("status").textContent).toBe("");
  await act(async () => { resolve(null); });
  await screen.findByRole("heading", { name: "Next page" });
  expect(screen.getByRole("status").textContent).toBe("");
  expect(screen.queryByRole("progressbar")).toBeNull();
});
test("a clicked destination is marked immediately and measured when its content commits", async () => {
  const { resolve } = fixture();
  performance.clearMeasures("community.navigation");
  const link = screen.getByRole("link", { name: "Next" });
  fireEvent.click(link);
  expect(link.getAttribute("data-route-pending")).toBe("true");
  expect(performance.getEntriesByName("community.navigation")).toHaveLength(0);

  await act(async () => { resolve(null); });
  await screen.findByRole("heading", { name: "Next page" });
  const [entry] = performance.getEntriesByName("community.navigation") as PerformanceMeasure[];
  expect(entry).toMatchObject({ entryType: "measure", detail: { trigger: "link", route: expect.any(String) } });
  expect(entry.duration).toBeGreaterThanOrEqual(0);
  performance.clearMeasures("community.navigation");
});
test("reduced motion keeps the Fluent progress bar indeterminate without animating its indicator", async () => {
  document.documentElement.dataset.motion = "off";
  const animate = vi.spyOn(Element.prototype, "animate");
  const { resolve } = fixture();
  fireEvent.click(screen.getByRole("link", { name: "Next" }));
  const progress = await screen.findByRole("progressbar");
  expect(progress.classList.contains("fui-ProgressBar")).toBe(true);
  expect(progress.getAttribute("data-motion-active")).toBe("false");
  expect(progress.hasAttribute("aria-valuenow")).toBe(false);
  expect(animate).not.toHaveBeenCalled();
  await act(async () => { resolve(null); });
});
test("query and hash edits preserve the input instance and focus", async () => {
  const { router } = fixture(), input = screen.getByRole("textbox", { name: "Draft" }); input.focus();
  await act(async () => { await router.navigate("/editor?q=updated#section"); });
  expect(screen.getByRole("textbox", { name: "Draft" })).toBe(input); expect(document.activeElement).toBe(input);
});
test("cancelling a pending navigation removes progress and ignores its eventual result", async () => {
  const { router, resolve } = fixture(); fireEvent.click(screen.getByRole("link", { name: "Next" })); await screen.findByRole("progressbar");
  await act(async () => { await router.navigate("/other"); }); await act(async () => { resolve(null); });
  expect(screen.getByRole("heading", { name: "Other page" })).toBeTruthy(); expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByRole("link", { name: "Next" }).hasAttribute("data-route-pending")).toBe(false);
});
test("an open global dialog retains focus across a pathname navigation", async () => {
  const { router } = fixture(true), input = screen.getByRole("textbox", { name: "Dialog input" }); input.focus();
  await act(async () => { await router.navigate("/other"); }); await new Promise(requestAnimationFrame);
  expect(document.activeElement).toBe(input);
});

function queuedFrames(){const frames:FrameRequestCallback[]=[];vi.stubGlobal("requestAnimationFrame",(fn:FrameRequestCallback)=>{frames.push(fn);return frames.length;});vi.stubGlobal("cancelAnimationFrame",vi.fn());return()=>{for(const frame of frames.splice(0))frame(performance.now());};}
test("UX focus race: a new-page input focused before the pending frame keeps its draft and focus",async()=>{
 const flush=queuedFrames(),{router}=fixture();await act(async()=>{await router.navigate("/other");});const input=screen.getByRole("textbox",{name:"Other draft"}) as HTMLInputElement;
 input.focus();fireEvent.change(input,{target:{value:"Fast new-page input"}});act(flush);expect(document.activeElement).toBe(input);expect(input.value).toBe("Fast new-page input");
});
test("UX focus race: a native hash change before the router catches up cancels pending content focus",async()=>{
 const flush=queuedFrames(),{router}=fixture(),control=screen.getByRole("button",{name:"Global action"}),before=window.location.href;control.focus();
 try{await act(async()=>{await router.navigate("/other");});window.history.replaceState(null,"","#fast-anchor");act(flush);expect(document.activeElement).toBe(control);}
 finally{window.history.replaceState(null,"",before);}
});

test("a route error gives visible and announced feedback while retrying", async () => {
  const failure = new Error("test loader failure");
  let firstLoad = true;
  let finish!: (value: null) => void;
  const retry = new Promise<null>(resolve => { finish = resolve; });
  const router = createMemoryRouter([{
    id: "root",
    path: "/",
    loader: () => {
      if (firstLoad) {
        firstLoad = false;
        throw failure;
      }
      return retry;
    },
    element: <h1>Recovered</h1>,
    errorElement: <ErrorCard error={failure} />,
  }]);
  render(<RouterProvider router={router} />);
  fireEvent.click(await screen.findByRole("button", { name: m.error_retry() }));
  const button = await screen.findByRole("button", { name: m.error_retrying() }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(screen.getByRole("status").textContent).toBe(m.error_retrying());
  await act(async () => { finish(null); });
  await screen.findByRole("heading", { name: "Recovered" });
  expect(screen.queryByRole("status")).toBeNull();
});

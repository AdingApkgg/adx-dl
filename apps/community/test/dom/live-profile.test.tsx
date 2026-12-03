import { act, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, test, vi } from "vitest";

import { ProfileObservationCapture, refreshProfileObservation, useProfileObservation } from "@/client/lib/live-profile";
import { DEFAULT_LIVE_PROFILE_SETTINGS } from "@/shared/live-profile";

const locationOn = { ...DEFAULT_LIVE_PROFILE_SETTINGS, country: true };
const browserOn = { ...DEFAULT_LIVE_PROFILE_SETTINGS, browser: true };
const sender = "abc2345678";
const alternate = "xyz2345678";
const publishPath = "/api/v1/me/profile/observation";
const readPath = "/api/v1/users/1/observation";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const flush = () => act(async () => {});
const time = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const noContent = () => new Response(null, { status: 204 });
const profileRecord = (browser: string) => Response.json({ observation: {
  countryCode: null, region: null, city: null, os: null, browser, observedAt: "2026-12-03T00:00:00.000Z",
} });

test("a StrictMode trial mount or an abandoned navigation does not issue a capture", async () => {
  const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => noContent());
  vi.stubGlobal("fetch", fetcher);
  const mount = () => render(
    <StrictMode><ProfileObservationCapture actorId={alternate} settings={locationOn} /></StrictMode>,
  );
  const abandoned = mount();
  abandoned.unmount();
  await flush();
  expect(fetcher).not.toHaveBeenCalled();
  const visible = mount();
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);
  visible.unmount();
  const remounted = mount();
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);
  remounted.unmount();
});

test("only authenticated entry captures, and settings changes do not rewrite that visit", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => noContent());
  vi.stubGlobal("fetch", fetcher);
  const capture = (actorId: string | null | undefined, settings = browserOn) => (
    <StrictMode><ProfileObservationCapture actorId={actorId} settings={settings} /></StrictMode>
  );
  const view = render(capture(undefined));
  await flush();
  expect(fetcher).not.toHaveBeenCalled();

  view.rerender(capture(sender, DEFAULT_LIVE_PROFILE_SETTINGS));
  await flush();
  expect(fetcher).not.toHaveBeenCalled();

  view.rerender(capture(sender));
  await flush();
  expect(fetcher).not.toHaveBeenCalled();

  view.rerender(capture(sender, { ...browserOn }));
  await time(120_000);
  expect(fetcher).not.toHaveBeenCalled();

  view.rerender(capture(sender, locationOn));
  await flush();
  expect(fetcher).not.toHaveBeenCalled();
  view.rerender(capture(sender, { ...locationOn, precision: "city" }));
  await flush();
  expect(fetcher).not.toHaveBeenCalled();
  view.rerender(capture(sender, { ...DEFAULT_LIVE_PROFILE_SETTINGS, precision: "city" }));
  await flush();
  expect(fetcher).not.toHaveBeenCalled();

  view.rerender(capture(null));
  await flush();
  view.rerender(capture(sender, locationOn));
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]).toMatchObject([publishPath, {
    method: "POST", cache: "no-store", credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-AstroDX-Actor": sender },
    body: "{}",
  }]);
  view.rerender(capture(sender, { ...locationOn, precision: "city" }));
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(fetcher.mock.calls.at(-1)?.[1]?.signal?.aborted).toBe(true);
});

function ProfileView({ owner = null }: { owner?: string | null }) {
  const observation = useProfileObservation("1", owner);
  return observation ? <span>{observation.browser}</span> : null;
}

test("a visitor reads an uncached observation once and sees the latest permission state on the next view", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => profileRecord("Chromium"));
  vi.stubGlobal("fetch", fetcher);
  const show = () => render(<StrictMode><ProfileView /></StrictMode>);
  const view = show();
  await flush();
  expect(screen.getByText("Chromium")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]).toMatchObject([readPath, { cache: "no-store", credentials: "same-origin" }]);
  await time(120_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Chromium")).toBeTruthy();

  view.unmount();
  fetcher.mockResolvedValueOnce(Response.json({ observation: null }));
  const nextView = show();
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Chromium")).toBeNull();
  nextView.unmount();
});

test("an explicit actor-bound GPS capture rereads only the corresponding open owner panel", async () => {
  let browser = "Chromium";
  const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    return String(input) === publishPath ? noContent() : profileRecord(browser);
  });
  vi.stubGlobal("fetch", fetcher);
  const view = render(<ProfileView owner={sender} />);
  await flush();
  expect(screen.getByText("Chromium")).toBeTruthy();

  await act(async () => { await refreshProfileObservation(alternate, "JP"); });
  expect(fetcher.mock.calls.filter(([path]) => path === readPath)).toHaveLength(1);

  browser = "Edge";
  await act(async () => { await refreshProfileObservation(sender, "JP"); });
  expect(screen.getByText("Edge")).toBeTruthy();
  expect(fetcher.mock.calls.at(-2)).toMatchObject([publishPath, {
    headers: { "Content-Type": "application/json", "X-AstroDX-Actor": sender },
    body: '{"gpsCountryCode":"JP"}',
  }]);
  expect(fetcher.mock.calls.filter(([path]) => path === readPath)).toHaveLength(2);
  const stopped = new AbortController();
  stopped.abort();
  await act(async () => { await refreshProfileObservation(sender, "JP", stopped.signal); });
  expect(fetcher.mock.calls.filter(([path]) => path === publishPath)).toHaveLength(2);
  view.unmount();
});

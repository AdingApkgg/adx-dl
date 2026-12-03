import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { LiveProfilePublisher, offerGpsCountry, useLiveProfileForeground, usePublicLiveProfile } from "@/client/lib/live-profile";
import { DEFAULT_LIVE_PROFILE_SETTINGS } from "@/shared/live-profile";

const locationOn = { ...DEFAULT_LIVE_PROFILE_SETTINGS, country: true };
const browserOn = { ...DEFAULT_LIVE_PROFILE_SETTINGS, browser: true };
const sender = "abc2345678";
const alternate = "xyz2345678";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function visibility(initial: boolean) {
  let foreground = initial;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => foreground ? "visible" : "hidden");
  return async (next: boolean) => {
    await act(async () => {
      foreground = next;
      document.dispatchEvent(new Event("visibilitychange"));
    });
  };
}

const time = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

test("only an opted-in foreground account sends a bound, same-origin heartbeat", async () => {
  vi.useFakeTimers();
  const show = visibility(false);
  const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetcher);
  const view = render(<LiveProfilePublisher actorId={sender} settings={DEFAULT_LIVE_PROFILE_SETTINGS} />);
  await show(true);
  await time(20_000);
  expect(fetcher).not.toHaveBeenCalled();

  await show(false);
  view.rerender(<LiveProfilePublisher actorId={sender} settings={browserOn} />);
  await time(20_000);
  expect(fetcher).not.toHaveBeenCalled();

  await show(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]).toMatchObject(["/api/v1/me/profile/live", {
    method: "POST", cache: "no-store", credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-AstroDX-Actor": sender },
    body: "{}",
  }]);
  await time(20_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await show(false);
  await time(40_000);
  expect(fetcher).toHaveBeenCalledTimes(2);
  view.unmount();
});

test("explicit GPS country is temporary and never reused by another or a re-signed-in account", async () => {
  vi.useFakeTimers();
  visibility(true);
  const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetcher);
  const view = render(<LiveProfilePublisher actorId={sender} settings={locationOn} />);
  const latest = () => fetcher.mock.calls.at(-1)?.[1];
  await act(async () => {});
  expect(latest()?.body).toBe("{}");

  await act(async () => { offerGpsCountry("JP", sender); });
  expect(latest()?.body).toBe('{"gpsCountryCode":"JP"}');
  await time(60_001);
  expect(latest()?.body).toBe("{}");

  await act(async () => { offerGpsCountry("CA", sender); });
  expect(latest()?.body).toBe('{"gpsCountryCode":"CA"}');
  await act(async () => { view.rerender(<LiveProfilePublisher actorId={alternate} settings={locationOn} />); });
  expect(latest()?.body).toBe("{}");
  expect(latest()?.headers).toMatchObject({ "X-AstroDX-Actor": alternate });
  const requests = fetcher.mock.calls.length;
  await act(async () => { offerGpsCountry("AU", sender); });
  expect(fetcher).toHaveBeenCalledTimes(requests);

  await act(async () => { view.rerender(<LiveProfilePublisher actorId={sender} settings={locationOn} />); });
  expect(latest()?.body).toBe("{}");
  expect(latest()?.headers).toMatchObject({ "X-AstroDX-Actor": sender });
  view.unmount();
});

function Snapshot() {
  const profile = usePublicLiveProfile("1");
  return profile ? <span>{profile.browser}</span> : null;
}

function SnapshotPage() {
  return useLiveProfileForeground() ? <Snapshot /> : null;
}

test("public reads poll in the foreground and drop old snapshots on error, empty reads and backgrounding", async () => {
  vi.useFakeTimers();
  const show = visibility(true);
  const response = (browser: string) => Response.json({ freshForMs: 60_000, live: {
    countryCode: null, region: null, city: null, os: null, browser,
  } });
  const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response("Chromium"));
  vi.stubGlobal("fetch", fetcher);
  const view = render(<SnapshotPage />);
  await act(async () => {});
  expect(screen.getByText("Chromium")).toBeTruthy();
  expect(fetcher.mock.calls[0]).toMatchObject(["/api/v1/users/1/live", {
    cache: "no-store", credentials: "same-origin",
  }]);

  fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await time(10_000);
  expect(screen.queryByText("Chromium")).toBeNull();
  await time(10_000);
  expect(screen.getByText("Chromium")).toBeTruthy();
  fetcher.mockResolvedValueOnce(Response.json({ live: null, freshForMs: 0 }));
  await time(10_000);
  expect(screen.queryByText("Chromium")).toBeNull();
  await time(10_000);
  expect(screen.getByText("Chromium")).toBeTruthy();

  await show(false);
  expect(screen.queryByText("Chromium")).toBeNull();
  const requests = fetcher.mock.calls.length;
  await time(20_000);
  expect(fetcher).toHaveBeenCalledTimes(requests);
  fetcher.mockImplementationOnce(() => new Promise(() => {}));
  await show(true);
  expect(screen.queryByText("Chromium")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(requests + 1);
  view.unmount();
});

test("a live snapshot expires between polls without extending the server TTL by request latency", async () => {
  vi.useFakeTimers();
  visibility(true);
  const fetcher = vi.fn(async () => {
    await new Promise(resolve => setTimeout(resolve, 1000));
    return Response.json({ freshForMs: 6000, live: {
      countryCode: null, region: null, city: null, os: null, browser: "Chromium",
    } });
  });
  vi.stubGlobal("fetch", fetcher);
  const view = render(<SnapshotPage />);
  await time(1000);
  expect(screen.getByText("Chromium")).toBeTruthy();
  await time(4999);
  expect(screen.getByText("Chromium")).toBeTruthy();
  await time(1);
  expect(screen.queryByText("Chromium")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
  view.unmount();
});

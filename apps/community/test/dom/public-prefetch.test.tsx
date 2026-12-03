import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { prefetchPublicNavigation, takePublicNavigation, usePublicNavigationPrefetch } from "@/client/lib/public-prefetch";
import { clientLoader as chartDetail } from "@/client/routes/public-chart-detail";
import { clientLoader as catalog } from "@/client/routes/public-charts";
import { clientLoader as forum } from "@/client/routes/forum";
import { clientLoader as profile } from "@/client/routes/user-profile";

const request = (path: string) => new Request(new URL(path, window.location.href));
const url = (path: string) => new URL(path, window.location.href);
const page = { items: [], nextCursor: null, total: 0 };
const facets = { tags: [], levels: [], designers: [] };
function fetchFixture() {
  const paths: { url: URL; init?: RequestInit }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const destination = new URL(String(input));
    paths.push({ url: destination, init });
    if (destination.pathname.endsWith("/facets")) return Response.json(facets);
    if (destination.pathname.endsWith("/related")) return Response.json([]);
    if (destination.pathname.endsWith("/boards")) return Response.json({ items: [] });
    if (destination.pathname.endsWith("/topics")) return Response.json({ pinned: [], items: [], nextCursor: null });
    if (destination.pathname.endsWith("/me")) return new Response(null, { status: 401 });
    if (destination.pathname === "/api/v1/users/5") return Response.json({
      id: "fixture", publicId: "5", name: "Fixture", bio: "", status: "active", hasLiveProfile: false,
    });
    if (destination.pathname === "/api/v1/charts/42") return new Response(null, { status: 404 });
    return Response.json(page);
  });
  vi.stubGlobal("fetch", fetch);
  return paths;
}

afterEach(() => {
  window.dispatchEvent(new Event("pagehide"));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("reuses the exact catalog prefetch on click while it is still in flight, once only", async () => {
  const started = Promise.withResolvers<Response>();
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(init?.credentials).toBe("omit");
    const destination = new URL(String(input));
    expect(destination.searchParams.get("tag")).toBe("exact");
    return destination.pathname.endsWith("/facets") ? Response.json(facets) : started.promise;
  });
  vi.stubGlobal("fetch", fetch);
  prefetchPublicNavigation(url("/en/charts?tag=exact#results"));
  const serverLoader = vi.fn();
  const args = { request: request("/en/charts?tag=exact"), serverLoader } as unknown as Parameters<typeof catalog>[0];
  expect(takePublicNavigation("catalog", request("/en/charts?tag=other"))).toBeUndefined();
  const awaited = catalog(args);
  expect(serverLoader).not.toHaveBeenCalled();
  started.resolve(Response.json(page));
  const result = await awaited;
  expect(result).toMatchObject(page);
  expect(fetch).toHaveBeenCalledTimes(2);
  await catalog(args);
  expect(serverLoader).toHaveBeenCalledTimes(1);
});

test("uses normal navigation after expiry and never speculates on a private or cross-origin route", async () => {
  vi.useFakeTimers();
  const calls = fetchFixture();
  prefetchPublicNavigation(url("/u/5/observation"));
  prefetchPublicNavigation(url("/forum/4"));
  prefetchPublicNavigation(url("/me/messages"));
  prefetchPublicNavigation(new URL("https://other.test/charts"));
  expect(calls).toHaveLength(0);
  prefetchPublicNavigation(url("/charts?tag=expired"));
  expect(calls).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(5001);
  expect(takePublicNavigation("catalog", request("/charts?tag=expired"))).toBeUndefined();
  expect(calls[0]?.init?.signal?.aborted).toBe(true);
});

test("preloads works anonymously but still reads profile settings on click", async () => {
  const calls = fetchFixture();
  const req = request("/u/5");
  prefetchPublicNavigation(url("/u/5"));
  expect(calls.map(call => call.url.pathname)).toEqual(["/api/v1/charts"]);
  expect(calls[0]?.url.searchParams.get("author")).toBe("5");
  expect(calls[0]?.init?.credentials).toBe("omit");
  const result = await profile({ request: req, params: { id: "5" }, serverLoader: vi.fn() } as unknown as Parameters<typeof profile>[0]);
  expect(result && "data" in result ? result.data.hasLiveProfile : undefined).toBe(false);
  expect(calls.map(call => call.url.pathname).sort()).toEqual(["/api/v1/charts", "/api/v1/me", "/api/v1/users/5"]);
});

test("fresh chart authorization can deny a click despite a warmed recommendation", async () => {
  const calls = fetchFixture();
  prefetchPublicNavigation(url("/charts/42"));
  const args = { request: request("/charts/42"), params: { id: "42" }, serverLoader: vi.fn() };
  await expect(chartDetail(args as unknown as Parameters<typeof chartDetail>[0]))
    .rejects.toMatchObject({ init: { status: 404 } });
  expect(calls.map(call => call.url.pathname)).toEqual(["/api/v1/charts/42/related", "/api/v1/charts/42"]);
});

test("preloads forum boards but starts a fresh viewer and topics read only on click", async () => {
  const calls = fetchFixture();
  prefetchPublicNavigation(url("/forum"));
  expect(calls.map(call => call.url.pathname)).toEqual(["/api/v1/discussions/boards"]);
  await forum({ request: request("/forum"), serverLoader: vi.fn() } as unknown as Parameters<typeof forum>[0]);
  expect(calls.map(call => call.url.pathname)).toEqual(["/api/v1/discussions/boards", "/api/v1/me", "/api/v1/discussions/topics"]);
});

function PrefetchLinks() {
  usePublicNavigationPrefetch();
  return <><a href="/charts?tag=focus">Catalog</a><button type="button">Other</button></>;
}

test("link intent is delayed and is cancelled when focus leaves before the dwell", async () => {
  vi.useFakeTimers();
  const calls = fetchFixture();
  const view = render(<PrefetchLinks />);
  const link = screen.getByRole("link");
  fireEvent.focusIn(link);
  fireEvent.focusOut(link, { relatedTarget: screen.getByRole("button") });
  await act(async () => { await vi.advanceTimersByTimeAsync(140); });
  expect(calls).toHaveLength(0);
  fireEvent.focusIn(link);
  await act(async () => { await vi.advanceTimersByTimeAsync(140); });
  expect(calls.map(call => call.url.pathname)).toEqual(["/api/v1/charts", "/api/v1/charts/facets"]);
  view.unmount();
});

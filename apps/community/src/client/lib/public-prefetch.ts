import { useEffect } from "react";

import { createApiClient } from "@/shared/api-client";
import type { PublicChartDto, PublicChartsPageDto } from "@/shared/charts";
import type { DiscussionBoard } from "@/shared/discussions";
import { publicChartFiltersFromParams } from "@/shared/public-chart-search";
import { discussionApi } from "../queries/discussions";
import { publicChartsApi, readPublicCatalog } from "../queries/public-charts";

type Prefetched = {
  catalog: Awaited<ReturnType<typeof readPublicCatalog>>;
  works: PublicChartsPageDto;
  related: PublicChartDto[];
  boards: DiscussionBoard[];
};
type Target = { kind: "catalog" } | { kind: "boards" } | { kind: "works" | "related"; id: string };
type Entry = {
  key: string;
  kind: keyof Prefetched;
  started: number;
  expires: ReturnType<typeof setTimeout>;
  controller: AbortController;
  result: Promise<Prefetched[keyof Prefetched] | undefined>;
};

const lifetime = 5000;
const intentDelay = 120;
let pending: Entry | undefined;

function target(url: URL): Target | undefined {
  const path = url.pathname.replace(/^\/(en|ja)(?=\/)/, "").replace(/\/$/, "");
  if (path === "/charts") return { kind: "catalog" };
  if (path === "/forum") return { kind: "boards" };
  const chart = /^\/charts\/([1-9]\d{0,18})$/.exec(path);
  if (chart) return { kind: "related", id: chart[1] };
  const author = /^\/u\/([1-9]\d{0,18})$/.exec(path);
  if (author) return { kind: "works", id: author[1] };
}

export function isPublicPrefetchDestination(url: URL) { return target(url) !== undefined; }

function cacheKey(url: URL) { return url.origin + url.pathname + url.search; }

function clear() {
  if (!pending) return;
  clearTimeout(pending.expires);
  pending.controller.abort();
  pending = undefined;
}

async function read(url: URL, destination: Target, signal: AbortSignal) {
  // Only anonymous catalogue projections reach this cache. No session, profile observation,
  // discussion content, chart authorization, or per-viewer state is read here.
  const api = createApiClient(url.origin, {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, credentials: "omit", cache: "no-store", redirect: "error" }),
  });
  if (destination.kind === "boards") return (await discussionApi(api).boards(signal)).items;
  if (destination.kind === "catalog") return readPublicCatalog(api, url, signal);
  const charts = publicChartsApi(api);
  if (destination.kind === "related") return charts.related(destination.id, signal);
  const filters = { ...publicChartFiltersFromParams(url.searchParams), author: destination.id };
  return charts.list(url.searchParams.get("cursor") ?? undefined, 20, filters, signal);
}

export function prefetchPublicNavigation(url: URL) {
  const destination = target(url);
  if (!destination || url.origin !== window.location.origin || cacheKey(url) === cacheKey(new URL(location.href))) return;
  const key = cacheKey(url), started = performance.now();
  if (pending?.key === key && started - pending.started < lifetime) return;
  clear();
  const controller = new AbortController();
  const result = read(url, destination, controller.signal).catch(() => {
    if (pending?.controller === controller) clear();
    return undefined;
  });
  const expires = setTimeout(clear, lifetime);
  pending = { key, kind: destination.kind, started, expires, controller, result };
}

export function takePublicNavigation<K extends keyof Prefetched>(kind: K, request: Request) {
  const entry = pending;
  if (!entry || entry.kind !== kind || entry.key !== cacheKey(new URL(request.url)) || request.signal.aborted) return;
  if (performance.now() - entry.started >= lifetime) {
    clear();
    return;
  }
  clearTimeout(entry.expires);
  pending = undefined;
  const cancel = () => entry.controller.abort();
  request.signal.addEventListener("abort", cancel, { once: true });
  return (entry.result as Promise<Prefetched[K] | undefined>).finally(() => request.signal.removeEventListener("abort", cancel));
}

export function usePublicNavigationPrefetch() {
  useEffect(() => {
    let anchor: HTMLAnchorElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const link = (value: EventTarget | null) => value instanceof Element ? value.closest<HTMLAnchorElement>("a[href]") : null;
    const resetIntent = () => { clearTimeout(timer); anchor = null; };
    function onIntent(event: FocusEvent | PointerEvent) {
      if ("pointerType" in event && event.pointerType === "touch") return;
      const next = link(event.target);
      if (!next || next === anchor || next.hasAttribute("download") || (next.target && next.target !== "_self")) return;
      const url = new URL(next.href);
      if (url.origin !== window.location.origin || !target(url)) return;
      resetIntent();
      anchor = next;
      timer = setTimeout(() => prefetchPublicNavigation(url), intentDelay);
    }
    function onLeave(event: FocusEvent | PointerEvent) {
      if (anchor && link(event.target) === anchor && link(event.relatedTarget) !== anchor) resetIntent();
    }
    const stop = () => { resetIntent(); clear(); };
    document.addEventListener("pointerover", onIntent);
    document.addEventListener("pointerout", onLeave);
    document.addEventListener("focusin", onIntent);
    document.addEventListener("focusout", onLeave);
    window.addEventListener("pagehide", stop);
    return () => {
      stop();
      document.removeEventListener("pointerover", onIntent);
      document.removeEventListener("pointerout", onLeave);
      document.removeEventListener("focusin", onIntent);
      document.removeEventListener("focusout", onLeave);
      window.removeEventListener("pagehide", stop);
    };
  }, []);
}

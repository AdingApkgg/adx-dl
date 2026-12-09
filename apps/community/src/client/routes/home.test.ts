import { QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, test } from "bun:test";
import { type ComponentType, createElement } from "react";
import { renderToReadableStream } from "react-dom/server.edge";
import { MemoryRouter, RouterContextProvider } from "react-router";

import { m } from "@/paraglide/messages.js";
import type { ApiClient } from "@/shared/api-client";
import type { PublicChartDto } from "@/shared/charts";
import type { StatsRanking } from "@/shared/community-stats";
import type { DiscoveryPage, SearchGroup } from "@/shared/discovery-search";
import { makeQueryClient } from "@/shared/query-client";
import { apiContext } from "@/shared/router-context";

import Home, { loader } from "./home";

const chart: PublicChartDto = {
  id: "public-chart", publicId: "42", versionId: "published", ordinal: 1, title: "Published song",
  artist: "Public artist", sourceSize: 100, description: "", credits: "", tags: [], releaseNote: "",
  publishedAt: "2026-10-10T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z", author: null,
  summary: { title: "Unpublished import title", artist: "", maidataMd5Base64: "hash", difficulties: [], warnings: [], audio: null, hasCover: false },
};
const group: SearchGroup = { status: "ready", items: [], total: 0, nextCursor: null };
const discovery: DiscoveryPage = {
  daily: chart, randomAvailable: true, collected: group, updated: group, lists: group, tags: { status: "ready", items: [] },
};

type LoaderData = ReturnType<typeof loader>;
type Fixture = {
  getDiscovery?: () => Promise<Response>;
  getCharts?: (args: unknown, options: { init: RequestInit }) => Promise<Response>;
  getLists?: () => Promise<Response>;
  getLeaderboard?: (args: unknown, options: { init: RequestInit }) => Response | Promise<Response>;
};

function contextFor({ getDiscovery, getCharts, getLists, getLeaderboard }: Fixture = {}) {
  const requests: string[] = [];
  const track = <Args extends unknown[]>(name: string, run: (...args: Args) => Response | Promise<Response>) =>
    async (...args: Args) => { requests.push(name); return run(...args); };
  const emptyPage = () => Response.json({ items: [], nextCursor: null });
  const api = {
    api: { v1: {
      discovery: { $get: track("discovery", getDiscovery ?? (() => Response.json(discovery))) },
      charts: { $get: track("charts", getCharts ?? emptyPage) },
      lists: { $get: track("lists", getLists ?? emptyPage) },
      site: {
        featured: { $get: track("featured", () => Response.json({ revision: 0, ids: [], items: [] })) },
        notices: { $get: track("notices", emptyPage) },
      },
      stats: { leaderboard: { $get: track("leaderboard", getLeaderboard ?? (() => Response.json({ items: [] }))) } },
    } },
  } as unknown as ApiClient;
  const context = new RouterContextProvider();
  context.set(apiContext, api);
  return { requests, context };
}

function visit(context: RouterContextProvider, signal?: AbortSignal) {
  const request = new Request("https://adxc.test/", { signal });
  return loader({ context, request, url: new URL(request.url), params: {}, pattern: "/:lang?" });
}

function render(data: LoaderData) {
  return renderToReadableStream(
    createElement(
      QueryClientProvider,
      { client: makeQueryClient() },
      createElement(
        MemoryRouter,
        { initialEntries: ["/"] },
        createElement(Home as unknown as ComponentType<{ loaderData: LoaderData }>, { loaderData: data }),
      )
    )
  );
}

async function htmlFor(data: LoaderData) {
  const stream = await render(data);
  return new Response(stream).text();
}

function expectHomeControls(html: string) {
  expect(html.match(/role="search"/g)).toHaveLength(1);
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toContain(m.site_name());
  expect(html).toContain('href="/charts"');
  expect(html).toContain('href="/me/charts/new"');
  expect(html).not.toContain(m.home_api_version({ version: 1 }));
}

describe("homepage loading", () => {
  test("streams the search and commands while discovery and heat load, then fills the daily chart without fetching fallbacks", async () => {
    const deferred = Promise.withResolvers<Response>();
    const heat = Promise.withResolvers<Response>();
    const { context, requests } = contextFor({ getDiscovery: () => deferred.promise, getLeaderboard: () => heat.promise });
    const data = visit(context);
    const reader = (await render(data)).getReader();
    const decoder = new TextDecoder();
    let shell = "";
    try {
      const first = await reader.read();
      expect(first.done).toBe(false);
      shell = decoder.decode(first.value, { stream: true });
      while (!shell.includes(m.home_play_heat_title())) {
        const chunk = await reader.read();
        if (chunk.done) break;
        shell += decoder.decode(chunk.value, { stream: true });
      }
      expectHomeControls(shell);
      expect(shell).toContain(m.home_play_heat_title());
      expect(shell).not.toContain(chart.title);
      expect(requests).toEqual(["discovery", "featured", "notices", "leaderboard"]);
    } finally {
      deferred.resolve(Response.json(discovery));
      heat.resolve(Response.json({ items: [] }));
    }
    let html = shell;
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      html += decoder.decode(chunk.value, { stream: true });
    }
    html += decoder.decode();
    expect(html).toContain(chart.title);
    expect(html).toContain('href="/charts/42"');
    expect(await data.catalog).toEqual({ discovery });
    expect(requests).toEqual(["discovery", "featured", "notices", "leaderboard"]);
  });

  test("fetches the seven-day play ranking without waiting for discovery", async () => {
    const deferred = Promise.withResolvers<Response>();
    const ranking = { publicId: "91", title: "Popular song", views: 96, downloads: 3, likes: 2, favorites: 1, plays: 54 } satisfies StatsRanking;
    const queries: unknown[] = [];
    const { context } = contextFor({
      getDiscovery: () => deferred.promise,
      getLeaderboard: args => {
        queries.push(args);
        return Response.json({ items: [ranking] });
      },
    });
    try {
      const data = visit(context);
      expect(queries).toEqual([{ query: { days: "7", sort: "plays" } }]);
      expect(await data.playHeat).toEqual([ranking]);
    } finally {
      deferred.resolve(Response.json(discovery));
    }
  });

  test("keeps the discovery catalog when the play ranking API fails", async () => {
    const { context } = contextFor({ getLeaderboard: () => new Response(null, { status: 503 }) });
    const data = visit(context);
    expect(await data.catalog).toEqual({ discovery });
    expect(await data.playHeat).toBeNull();
  });

  test("reads eight fresh public charts and public lists only when discovery is unavailable", async () => {
    const items = [chart];
    const { context, requests } = contextFor({
      getDiscovery: async () => new Response(null, { status: 503 }),
      getCharts: async (args, options) => {
        expect(args).toEqual({ query: { limit: "8" } });
        expect(options.init.cache).toBe("no-store");
        expect(options.init.signal).toBeInstanceOf(AbortSignal);
        return Response.json({ items, nextCursor: null });
      },
    });
    const data = visit(context);
    const catalog = await data.catalog;
    expect(catalog).toMatchObject({ discovery: null, publicCharts: { items }, lists: [] });
    const html = await htmlFor(data);
    expectHomeControls(html);
    expect(html).toContain(chart.title);
    expect(html).not.toContain(chart.summary.title);
    expect(requests).toEqual(["discovery", "featured", "notices", "leaderboard", "charts", "lists"]);

    items.length = 0;
    const current = visit(context);
    expect(await current.catalog).toMatchObject({ publicCharts: { items: [] } });
    expect(await htmlFor(current)).toContain(m.public_charts_empty());
  });

  test("distinguishes fallback API failure from an empty catalog without blocking the home controls", async () => {
    const fail = async () => new Response(null, { status: 503 });
    const { context } = contextFor({ getDiscovery: fail, getCharts: fail });
    const html = await htmlFor(visit(context));
    expectHomeControls(html);
    expect(html).toContain(m.public_charts_unavailable());
    expect(html).not.toContain(m.public_charts_empty());
  });

  test("does not start fallback requests after the visitor leaves", async () => {
    const navigation = new AbortController();
    const deferred = Promise.withResolvers<Response>();
    const { context, requests } = contextFor({ getDiscovery: () => deferred.promise });
    const data = visit(context, navigation.signal);
    navigation.abort();
    deferred.resolve(new Response(null, { status: 503 }));
    expect(await data.catalog).toEqual({ discovery: null, publicCharts: null, lists: null });
    expect(requests).toEqual(["discovery", "featured", "notices", "leaderboard"]);
  });

  test("cancels the play ranking request when the visitor leaves", async () => {
    const navigation = new AbortController();
    let playSignal: AbortSignal | null | undefined;
    const { context } = contextFor({
      getLeaderboard: (_args, { init }) => {
        playSignal = init.signal;
        return Response.json({ items: [] });
      },
    });
    visit(context, navigation.signal);
    navigation.abort();
    expect(playSignal?.aborted).toBe(true);
  });
});

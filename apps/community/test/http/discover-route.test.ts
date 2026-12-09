import { QueryClientProvider } from "@tanstack/react-query";
import { expect, test } from "bun:test";
import { type ComponentProps, type ComponentType, createElement } from "react";
import { renderToReadableStream } from "react-dom/server.edge";
import { createStaticHandler, MemoryRouter, RouterContextProvider } from "react-router";

import { discovery_title, discovery_unavailable, discovery_empty } from "@/paraglide/messages.js";
import { paraglideMiddleware } from "@/paraglide/server.js";
import { createInProcessApi } from "@/server/in-process-api";
import { ApiError } from "@/shared/api-client";
import type { PublicChartDto } from "@/shared/charts";
import type { DiscoveryPage, SearchGroup } from "@/shared/discovery-search";
import { makeQueryClient } from "@/shared/query-client";
import { apiContext } from "@/shared/router-context";

import Discover, { loader } from "@/client/routes/discover";

const chart: PublicChartDto = {
  id: "public-chart", publicId: "42", versionId: "published", ordinal: 1, title: "Primary song ♪",
  artist: "Public artist", sourceSize: 100, description: "", credits: "", tags: [], releaseNote: "",
  publishedAt: "2026-10-10T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z", author: null,
  summary: { title: "Unpublished import title", artist: "", maidataMd5Base64: "hash", difficulties: [], warnings: [], audio: null, hasCover: false },
};
const empty: SearchGroup = { status: "ready", items: [], total: 0, nextCursor: null };
const primary = {
  collected: empty,
  updated: { ...empty, total: 1, items: [{ type: "charts", publicId: "42", title: chart.title, description: "", url: "/charts/42", updatedAt: chart.updatedAt, reason: null, chart }] },
} satisfies Pick<DiscoveryPage, "collected" | "updated">;
const extras = {
  lists: empty,
  tags: { status: "ready", items: [{ key: "ancillary", label: "Ancillary tag", count: 1 }] },
  daily: { ...chart, title: "Daily recommendation" }, randomAvailable: true,
} satisfies Omit<DiscoveryPage, "collected" | "updated">;

const path = "/en/discover";
const handler = createStaticHandler([{ id: "discover", path, loader }]);
const encoder = new TextEncoder();
function fixture(signal?: AbortSignal, reply?: () => Response | Promise<Response>) {
  const { readable, writable } = new TransformStream<Uint8Array>();
  const writer = writable.getWriter();
  const requests: string[] = [];
  const context = new RouterContextProvider();
  context.set(apiContext, createInProcessApi({
    request: async (input: RequestInfo | URL) => {
      const target = new URL(String(input)).pathname;
      requests.push(target);
      if (reply) return reply();
      if (target === "/api/v1/discovery") return Response.json({ ...primary, ...extras });
      return new Response(readable, { headers: { "Content-Type": "application/x-ndjson" } });
    },
  }, new Request("https://adxc.test/"), {
    origin: "https://adxc.test", requestId: "discover-test", clientIp: "203.0.113.7",
  }, () => undefined));
  return { requests, context, writer, request: new Request(`https://adxc.test${path}`, { signal }) };
}

async function render({ request, context }: ReturnType<typeof fixture>) {
  return paraglideMiddleware(request, async () => {
    const result = await handler.query(request, { requestContext: context });
    if (result instanceof Response) return result;
    expect(result.statusCode).toBe(200);
    expect(result.loaderHeaders.discover?.get("Cache-Control")).toBe("private, no-store");
    return new Response(await renderToReadableStream(
      createElement(QueryClientProvider, { client: makeQueryClient() },
        createElement(MemoryRouter, { initialEntries: [path] },
          createElement(Discover as ComponentType<Pick<ComponentProps<typeof Discover>, "loaderData">>, {
            loaderData: result.loaderData.discover,
          })
        )
      )
    ));
  });
}

async function readUntil(reader: ReadableStreamDefaultReader<string>, marker?: string) {
  let html = "";
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    html += chunk.value;
    if (marker && html.includes(marker)) break;
  }
  return html;
}

test("discover streams localized search and directories, then primary results before extras", async () => {
  const f = fixture();
  const reader = (await render(f)).body!.pipeThrough(new TextDecoderStream()).getReader();
  try {
    const shell = await readUntil(reader, "</main>");
    expect(shell).toContain(discovery_title({}, { locale: "en" }));
    expect(shell).toContain('role="search"');
    expect(shell).toContain('method="get"');
    expect(shell).toContain('action="/en/search"');
    for (const href of ["/feed.xml", "/en/authors", "/en/tags", "/en/lists"]) expect(shell).toContain(`href="${href}"`);
    expect(shell).not.toContain(chart.title);
    expect(shell).not.toContain(extras.daily.title);
    const bytes = encoder.encode(`${JSON.stringify(primary)}\n`);
    const split = bytes.indexOf(0xe2) + 1; // split the UTF-8 music note across chunks
    await f.writer.write(bytes.subarray(0, split));
    await f.writer.write(bytes.subarray(split));
    const charts = await readUntil(reader, chart.title);
    expect(charts).toContain(chart.title);
    expect(charts).toContain('href="/en/charts/42"');
    expect(charts).toContain(discovery_empty({}, { locale: "en" }));
    expect(charts).not.toContain(extras.daily.title);
    expect(charts).not.toContain("Ancillary tag");
    await f.writer.write(encoder.encode(`${JSON.stringify(extras)}\n`));
    await f.writer.close();
    const final = await readUntil(reader);
    expect(final).toContain(extras.daily.title);
    expect(final).toContain('href="/en/tags/ancillary"');
    expect(f.requests).toEqual(["/api/v1/discovery/stream"]);
  } finally {
    void reader.cancel().catch(() => undefined);
    void f.writer.abort().catch(() => undefined);
  }
});

test("a failed extras stage leaves charts and shows a localized unavailable state", async () => {
  const f = fixture();
  const response = await render(f);
  const html = response.text();
  expect(f.requests).toEqual(["/api/v1/discovery/stream"]);
  await f.writer.write(encoder.encode(`${JSON.stringify({ collected: primary.updated, updated: primary.updated })}\n`));
  await f.writer.close();
  const rendered = await html;
  expect(rendered).toContain(chart.title);
  expect(rendered).toContain(discovery_unavailable({}, { locale: "en" }));
  expect(rendered).not.toContain(discovery_empty({}, { locale: "en" }));
  expect(rendered).not.toContain(extras.daily.title);
});

test("a failed chart stage leaves the usable search shell without looking empty", async () => {
  const f = fixture();
  const response = await render(f);
  const html = response.text();
  expect(f.requests).toEqual(["/api/v1/discovery/stream"]);
  await f.writer.close();
  const rendered = await html;
  expect(rendered).toContain('action="/en/search"');
  expect(rendered).toContain(discovery_unavailable({}, { locale: "en" }));
  expect(rendered).not.toContain(discovery_empty({}, { locale: "en" }));
});

for (const [name, reply] of [
  ["503", () => Response.json({ error: { code: "UNAVAILABLE", message: "Unavailable" } }, { status: 503 })],
  ["transport rejection", () => Promise.reject(new TypeError("Discovery transport failed"))],
  ["missing body", () => new Response(null)],
] as const) {
  test(`${name} before streaming leaves a usable search shell with unavailable groups`, async () => {
    const f = fixture(undefined, reply);
    const rendered = await (await render(f)).text();
    expect(rendered).toContain('action="/en/search"');
    expect(rendered).toContain('role="search"');
    expect(rendered).toContain('href="/en/authors"');
    expect(rendered).toContain(discovery_unavailable({}, { locale: "en" }));
    expect(rendered).not.toContain(discovery_empty({}, { locale: "en" }));
    expect(f.requests).toEqual(["/api/v1/discovery/stream"]);
  });
}

for (const status of [401, 403]) {
  test(`${status} before streaming remains an auth error, not an anonymous shell`, async () => {
    const f = fixture(undefined, () => Response.json({ error: { code: "AUTH_REQUIRED", message: "Sign in" } }, { status }));
    const result = await handler.query(f.request, { requestContext: f.context });
    expect(result).not.toBeInstanceOf(Response);
    if (result instanceof Response) throw new Error("Expected route error");
    expect(result.errors?.discover).toBeInstanceOf(ApiError);
    expect(result.errors?.discover).toMatchObject({ status, code: "AUTH_REQUIRED", message: "Sign in" });
    expect(result.loaderData.discover).toBeUndefined();
  });
}

test("stalled in-process response headers respect the deadline and leave the search shell usable", async () => {
  let headers!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { headers = resolve; });
  const f = fixture(undefined, () => pending);
  const rendering = render(f).then(response => response.text());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rendered = await Promise.race([
      rendering,
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 5500); }),
    ]);
    expect(rendered).not.toBeNull();
    expect(rendered).toContain('action="/en/search"');
    expect(rendered).toContain(discovery_unavailable({}, { locale: "en" }));
    expect(rendered).not.toContain(discovery_empty({}, { locale: "en" }));
    expect(f.requests).toEqual(["/api/v1/discovery/stream"]);
  } finally {
    clearTimeout(timer);
    headers(new Response(null));
    await rendering.catch(() => undefined);
  }
}, 6500);

test("leaving the page cancels the in-process stream", async () => {
  const navigation = new AbortController();
  const f = fixture(navigation.signal);
  const response = await render(f);
  expect(f.requests).toEqual(["/api/v1/discovery/stream"]);
  const closed = f.writer.closed.catch(() => undefined);
  navigation.abort();
  await closed;
  expect(await response.text()).toContain('action="/en/search"');
});

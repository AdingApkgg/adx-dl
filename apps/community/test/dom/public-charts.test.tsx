import Search from "@/client/routes/search";
import type { SearchResult } from "@/shared/discovery-search";
import { reasonLabel } from "@/client/components/discovery-search";
import { QueryClientProvider } from "@tanstack/react-query";
import { makeQueryClient } from "@/shared/query-client";
import { m } from "@/paraglide/messages.js";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {isValidElement,useState,type ComponentType,type ReactNode} from "react";
import {createMemoryRouter,createRoutesFromElements,RouterProvider,Routes,type MemoryRouterProps,RouterContextProvider,useLocation} from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import PublicCharts, { loader as catalogLoader, headers as catalogHeaders, meta as catalogMeta } from "@/client/routes/public-charts";
import PublicChartDetail, { loader as detailLoader, meta as detailMeta } from "@/client/routes/public-chart-detail";
import { createApiClient } from "@/shared/api-client";
import type { PublicChartDto, PublicChartsPageDto } from "@/shared/charts";
import { apiContext } from "@/shared/router-context";
function MemoryRouter({children,initialEntries}:MemoryRouterProps){
  const [router]=useState(()=>createMemoryRouter(isValidElement<{children:ReactNode}>(children)&&children.type===Routes?createRoutesFromElements(children.props.children):[{path:"*",element:children}],{initialEntries}));
  return <RouterProvider router={router}/>;
}
const chart: PublicChartDto = { description: "", credits: "", tags: [], releaseNote: "",
  id: "public", publicId: "42", versionId: "selected", ordinal: 2, title: "Published title", artist: "Snapshot artist", sourceSize: 1024,
  publishedAt: "2026-10-10T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z", author: { publicId: "1", id: "alice", name: "Alice", image: null },
  summary: { title: "Private title must not become metadata", artist: "Private artist", maidataMd5Base64: "hash", difficulties: [{ difficulty: 4, level: "12+", noteCount: 3, durationMs: 5000, previewSupported: true }, { difficulty: 5, level: null, noteCount: null, durationMs: null, previewSupported: false }], warnings: [], audio: null, hasCover: false },
};
const SearchPage = Search as unknown as ComponentType<{ loaderData: SearchResult }>;
const Catalog = PublicCharts as unknown as ComponentType<{ loaderData: PublicChartsPageDto }>;
type ChartDetailData = Exclude<Awaited<ReturnType<typeof detailLoader>>, Response>["data"];
type DetailFixture = PublicChartDto & Partial<Pick<ChartDetailData, "related" | "other" | "lists">>;
const DetailComponent = PublicChartDetail as unknown as ComponentType<{ loaderData: DetailFixture }>;
function Detail(props: { loaderData: DetailFixture }) {
  const client = makeQueryClient(); client.setQueryData(["me"], null);
  return <QueryClientProvider client={client}><DetailComponent {...props} /></QueryClientProvider>;
}
afterEach(() => vi.unstubAllGlobals());
test("catalog links to public details, names authors and anonymous content, shows difficulties, fallback cover and encoded cursor", () => {
  render(<MemoryRouter><Catalog loaderData={{ items: [chart, { ...chart, id: "anon", title: "Anonymous chart", author: null }], nextCursor: "next/+=" }} /></MemoryRouter>);
  const link = screen.getByRole("link", { name: /Published title/ });
  expect(link.getAttribute("href")).toBe("/charts/42");
  expect(link.textContent).toContain("Alice");
  expect(link.textContent).toContain("12+");
  expect(link.textContent).toContain("暂不支持预览");
  expect(screen.getByRole("link", { name: /Anonymous chart/ }).textContent).toContain("已注销用户");
  expect(screen.getByRole("link", { name: "下一页" }).getAttribute("href")).toBe("/charts?cursor=next%2F%2B%3D");
  expect(screen.getAllByText("封面 · 未附带").length).toBe(2);
});
test("catalog opens with cards and search fields while filter counts are still loading", async () => {
  const facets = Promise.withResolvers<Response>();
  const request = new Request("https://community.test/charts?tag=early");
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(init?.signal).toBe(request.signal);
    if (url.pathname.endsWith("/facets")) return facets.promise;
    expect(url.searchParams.get("limit")).toBe("20");
    return Response.json({ items: [chart], nextCursor: null });
  }));
  const result = await catalogLoader({ context: context(), url: new URL(request.url), request } as unknown as Parameters<typeof catalogLoader>[0]);
  render(<MemoryRouter initialEntries={["/charts?tag=early"]}><PublicCharts loaderData={result.data} params={{}} matches={[] as never} /></MemoryRouter>);
  expect(screen.getByRole("link", { name: /Published title/ })).toBeTruthy();
  const search = within(screen.getByRole("search")).getByRole("searchbox");
  fireEvent.change(search, { target: { value: "Keep this text" } });
  const hints = { tags: [{ key: "late", label: "New hint", count: 2 }], levels: [{ value: "12+", count: 3 }], designers: [] };
  await act(async () => {
    facets.resolve(Response.json(hints));
    expect(await result.data.facets).toEqual(hints);
  });
  const form = screen.getByRole("search");
  const remove = within(form).getByRole("link", { name: m.ui_remove_filter({ filter: "early" }) });
  expect(remove.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(remove.getAttribute("href")).toBe("/charts");
  remove.focus();
  expect(document.activeElement).toBe(remove);

  for (const [name, field, value] of [["New hint (2)", "tagLines", "early\nlate"], ["12+ (3)", "levelLines", "12+"]]) {
    const add = within(form).getByText(name).closest("button")!;
    expect(add.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    add.focus();
    fireEvent.click(add);
    expect(document.activeElement).toBe(add);
    expect(form.querySelector<HTMLTextAreaElement>(`textarea[name="${field}"]`)?.value).toBe(value);
  }
  expect(within(screen.getByRole("search")).getByRole("searchbox")).toBe(search);
  expect((search as HTMLInputElement).value).toBe("Keep this text");
});

test("chart search has one search field and keeps search text and view when clearing filters", async () => {
  const empty = { status: "ready", items: [], total: 0, nextCursor: null } as const;
  const result: SearchResult = {
    type: "charts", query: "Published", facets: null,
    groups: {
      charts: { ...empty, total: 1, items: [{
        type: "charts", publicId: chart.publicId, title: chart.title, description: "", url: "/charts/42",
        updatedAt: chart.updatedAt, reason: { kind: "alias", label: "Published alias" }, chart,
      }] },
      authors: { ...empty, items: [] }, lists: { ...empty, items: [] }, topics: { ...empty, items: [] },
    },
  };
  const router = createMemoryRouter([{ path: "/search", element: <SearchPage loaderData={result} /> }], {
    initialEntries: ["/search?q=Published&type=charts&view=list&difficulty=4"],
  });
  render(<RouterProvider router={router} />);
  expect(screen.getAllByRole("search")).toHaveLength(1);
  const resultCard = screen.getByRole("link", { name: /Published title/ });
  expect(resultCard.textContent).toContain("Published alias");
  const reset = screen.getByRole("link", { name: m.public_charts_clear() });
  const resetParams = new URL(reset.getAttribute("href")!, "https://community.test").searchParams;
  expect(Object.fromEntries(resetParams)).toEqual({ q: "Published", sort: "relevance", type: "charts", view: "list" });
  const input = screen.getByRole("combobox", { name: m.discovery_search_label() });
  fireEvent.change(input, { target: { value: "Another" } });
  await act(async () => { fireEvent.submit(input.closest("form")!); });
  expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toMatchObject({
    q: "Another", difficulty: "4", type: "charts", view: "list",
  });
});

test("cover load failure keeps catalog card readable", () => {
  render(<MemoryRouter><Catalog loaderData={{ items: [{ ...chart, summary: { ...chart.summary, hasCover: true } }], nextCursor: null }} /></MemoryRouter>);
  const image = document.querySelector("img")!;
  expect(image.getAttribute("src")).toBe("/api/v1/charts/42/versions/selected/assets/cover");
  expect(image.closest('[data-cover-fit="contain"]')).toBeTruthy();
  expect(image.classList.contains("object-contain")).toBe(true);
  fireEvent.error(image);
  expect(screen.getByText("封面 · 未附带")).toBeTruthy();
});
test("public detail exposes original download, selected version, author and silent unsupported preview fallbacks", () => {
  render(<MemoryRouter><Detail loaderData={chart} /></MemoryRouter>);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Published title");
  expect(screen.getByRole("link", { name: "下载原始 ZIP" }).getAttribute("href")).toBe("/api/v1/charts/42/download");
  expect(screen.getByRole("link", { name: /发布者：Alice/ }).getAttribute("href")).toBe("/u/1");
  expect(screen.getByText("公开版本 ID：selected")).toBeTruthy();
  expect(screen.getByText("未附带（可静音预览）")).toBeTruthy();
  expect((within(document.getElementById("chart-preview")!).getByRole("option", { name: /MASTER/ }) as HTMLOptionElement).disabled).toBe(true);
});
test("empty catalog remains understandable", () => {
  render(<MemoryRouter><Catalog loaderData={{ items: [], nextCursor: null }} /></MemoryRouter>);
  expect(screen.getByText("还没有公开谱面。")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "下一页" })).toBeNull();
});
function context() { const context = new RouterContextProvider(); context.set(apiContext, createApiClient("https://community.test")); return context; }
function detailArgs(request = new Request("https://community.test/charts/42")) {
  return { context: context(), params: { id: "42" }, request } as unknown as Parameters<typeof detailLoader>[0];
}

test("public detail opens while related works load and renders each recommendation as it becomes ready", async () => {
  const related = Promise.withResolvers<Response>();
  const request = new Request("https://community.test/charts/42");
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/v1/charts/42") return Response.json(chart);
    if (path === "/api/v1/charts/42/related") {
      expect(init?.signal).toBe(request.signal);
      return related.promise;
    }
    if (path === "/api/v1/charts") {
      return Response.json({ items: [chart, { ...chart, id: "other", publicId: "43", title: "Another work by Alice" }], nextCursor: null });
    }
    if (path === "/api/v1/charts/42/public-lists") return Response.json([]);
    return Response.json({}, { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);

  const result = await detailLoader(detailArgs(request));
  if (result instanceof Response) throw result;
  expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname)).toContain("/api/v1/charts/42/public-lists");
  render(<MemoryRouter><Detail loaderData={result.data} /></MemoryRouter>);
  expect(screen.getByRole("heading", { level: 1, name: chart.title })).toBeTruthy();
  expect(screen.getByRole("link", { name: m.public_chart_download() })).toBeTruthy();
  expect(screen.getByRole("region", { name: m.chart_metadata_related() }).getAttribute("aria-busy")).toBe("true");
  expect(await screen.findByRole("heading", { name: "Another work by Alice" })).toBeTruthy();

  related.resolve(Response.json([{ ...chart, id: "related", publicId: "44", title: "Related chart" }]));
  expect(await screen.findByRole("heading", { name: "Related chart" })).toBeTruthy();
  expect(screen.getByRole("region", { name: m.chart_metadata_related() }).hasAttribute("aria-busy")).toBe(false);
});

test("leaving before the primary chart resolves skips recommendation reads", async () => {
  const controller = new AbortController();
  const fetcher = vi.fn(async () => {
    controller.abort();
    return Response.json(chart);
  });
  vi.stubGlobal("fetch", fetcher);
  const request = new Request("https://community.test/charts/42", { signal: controller.signal });

  await expect(detailLoader(detailArgs(request))).rejects.toMatchObject({ name: "AbortError" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("SSR loaders use only public API, no-store, and fetch fresh state for every navigation", async () => {
  const paths: string[] = []; let current = chart;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname; paths.push(path);
    expect(init?.cache).toBe("no-store");
    return Response.json(path.endsWith("/related") || path.endsWith("/public-lists") ? [] : path.endsWith("/42") ? current : { items: [current], nextCursor: null });
  }));
  const ctx = context();
  const args = { ...detailArgs(), context: ctx };
  expect(((await detailLoader(args)) as { data: PublicChartDto }).data.title).toBe("Published title");
  current = { ...chart, title: "Updated snapshot" };
  expect(((await detailLoader(args)) as { data: PublicChartDto }).data.title).toBe("Updated snapshot");
  const result = await catalogLoader({ context: ctx, url: new URL("https://community.test/charts"), request: new Request("https://community.test/charts") } as unknown as Parameters<typeof catalogLoader>[0]);
  expect(result.init?.headers).toMatchObject({ "Cache-Control": "private, no-store" });
  expect(catalogHeaders()).toMatchObject({ "Cache-Control": "private, no-store" });
  expect(paths).toEqual(["/api/v1/charts/42", "/api/v1/charts/42/related", "/api/v1/charts", "/api/v1/charts/42/public-lists", "/api/v1/charts/42", "/api/v1/charts/42/related", "/api/v1/charts", "/api/v1/charts/42/public-lists", "/api/v1/charts", "/api/v1/charts/facets"]);
});
test.each([404, 503])("public detail error %s stays no-store and noindex without private fallback", async status => {
  const fetcher = vi.fn(async () => Response.json({ error: { code: "NOT_FOUND", message: "Unavailable" } }, { status }));
  vi.stubGlobal("fetch", fetcher);
  const result = await detailLoader({ ...detailArgs(), params: { id: "missing" } }).catch(error => error);
  expect(result.init).toMatchObject({ status, headers: { "Cache-Control": "private, no-store" } });
  expect(detailMeta({ loaderData: undefined } as unknown as Parameters<typeof detailMeta>[0])).toContainEqual({ name: "robots", content: "noindex" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
test("detail metadata derives only published snapshot and catalog cursor pages are noindex", () => {
  const matches = [{ id: "root", loaderData: { origin: "https://community.test" } }];
  const head = detailMeta({ loaderData: chart, matches, location: { pathname: "/charts/42" } } as unknown as Parameters<typeof detailMeta>[0]);
  expect(JSON.stringify(head)).toContain("Published title");
  expect(JSON.stringify(head)).not.toContain("Private");
  expect(catalogMeta({ loaderData: { items: [chart] }, matches, location: { pathname: "/charts", search: "?cursor=next" } } as unknown as Parameters<typeof catalogMeta>[0])).toContainEqual({ name: "robots", content: "noindex,follow" });
});

test("public card difficulty pills name the playable difficulty without relying on color", () => {
  render(<MemoryRouter><Catalog loaderData={{ items: [chart], nextCursor: null }} /></MemoryRouter>);
  const link = screen.getByRole("link", { name: /Published title/ });
  expect(link.textContent).toContain("EXPERT");
  expect(link.textContent).toContain("MASTER");
  expect(link.textContent).toContain("12+");
  expect(link.textContent).toContain("暂不支持预览");
});

test("public detail has a visible preview shortcut and sharing without eager preview assets", () => {
  const fetcher = vi.fn(async(_input:RequestInfo|URL)=>Response.json({items:[],nextCursor:null,chartId:"42",versionId:"selected",difficulties:[],relatedTopics:[],count:0})); vi.stubGlobal("fetch", fetcher);
  render(<MemoryRouter><Detail loaderData={chart} /></MemoryRouter>);
  const download = screen.getByRole("link", { name: "下载原始 ZIP" });
  const previewLink = screen.getByRole("link", { name: "预览谱面" });
  const share = screen.getByRole("button", { name: "分享谱面" });
  const preview = document.getElementById("chart-preview")!;
  const summary = document.getElementById("chart-difficulties")!;

  expect(download.compareDocumentPosition(previewLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(download.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(previewLink.getAttribute("href")).toBe("#chart-preview");
  expect(screen.getByRole("link", { name: "谱面评论" }).getAttribute("href")).toBe("#chart-discussion");
  expect(document.getElementById("chart-discussion")).toBeTruthy();
  expect(preview.getAttribute("tabindex")).toBe("0");
  expect(within(preview).getAllByRole("combobox", { name: "难度" })).toHaveLength(1);
  expect(within(summary).queryAllByRole("button")).toHaveLength(0);
  expect(fetcher.mock.calls.every(call => !String(call[0]).includes("/assets/"))).toBe(true);
});
test("detail without supported difficulties explains the limit and keeps download and sharing available", () => {
  render(<MemoryRouter><Detail loaderData={{ ...chart, summary: { ...chart.summary, difficulties: chart.summary.difficulties.map(row => ({ ...row, previewSupported: false })) } }} /></MemoryRouter>);
  expect(screen.queryByRole("link", { name: "预览谱面" })).toBeNull();
  expect(screen.queryByRole("region", { name: "公开谱面预览" })).toBeNull();
  expect(screen.getByText("此版本暂不支持在线预览，仍可下载谱面。")).toBeTruthy();
  expect(screen.getByRole("button", { name: "分享谱面" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "下载原始 ZIP" })).toBeTruthy();
});


test.each(["/en/charts/12345678-1234-4234-8234-123456789012/", "/en/Charts/12345678-1234-4234-8234-123456789012"])("legacy UUID %s redirects without looping while preserving locale and query", async path => {
  const fetcher = vi.fn(async () => Response.json(chart));
  vi.stubGlobal("fetch", fetcher);
  const args = { context: context(), params: { id: "12345678-1234-4234-8234-123456789012" }, request: new Request(`https://community.test${path}?from=share`) } as unknown as Parameters<typeof detailLoader>[0];
  const response = await detailLoader(args);
  expect(response).toBeInstanceOf(Response);
  expect((response as Response).status).toBe(302);
  expect((response as Response).headers.get("location")).toBe("/en/charts/42?from=share");
  expect((response as Response).headers.get("cache-control")).toBe("private, no-store");
  expect(fetcher).toHaveBeenCalledTimes(1);
});


function SearchLocation() {
  const { pathname, search } = useLocation();
  return <output data-testid="search-location">{pathname + search}</output>;
}

test("filter changes reset the cursor and preserve Unicode search in the URL", () => {
  render(<MemoryRouter initialEntries={["/charts?q=old&cursor=oldpage"]}><Catalog loaderData={{ items: [], nextCursor: null }} /><SearchLocation /></MemoryRouter>);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "星テスト %_" } });
  fireEvent.change(screen.getByRole("combobox", { name: m.chart_difficulties() }), { target: { value: "4" } });
  fireEvent.change(screen.getByRole("combobox", { name: m.public_charts_sort() }), { target: { value: "published" } });
  fireEvent.submit(screen.getByRole("search"));
  const at = new URL(screen.getByTestId("search-location").textContent!, "https://community.test");
  expect(at.searchParams.get("q")).toBe("星テスト %_");
  expect(at.searchParams.get("difficulty")).toBe("4");
  expect(at.searchParams.get("sort")).toBe("published");
  expect(at.searchParams.has("cursor")).toBe(false);
});
test("a direct filtered cursor page returns to its filtered first page", () => {
  render(<MemoryRouter initialEntries={["/charts?q=star&difficulty=4&sort=published&cursor=page2"]}><Catalog loaderData={{ items: [chart], nextCursor: "page3" }} /></MemoryRouter>);
  const previous = new URL(screen.getByRole("link", { name: "上一页" }).getAttribute("href")!, "https://community.test");
  const next = new URL(screen.getByRole("link", { name: "下一页" }).getAttribute("href")!, "https://community.test");
  expect(previous.searchParams.get("q")).toBe("star");
  expect(previous.searchParams.get("difficulty")).toBe("4");
  expect(previous.searchParams.get("sort")).toBe("published");
  expect(previous.searchParams.has("cursor")).toBe(false);
  expect(next.searchParams.get("q")).toBe("star");
  expect(next.searchParams.get("cursor")).toBe("page3");
});
test("the filtered first page does not offer a misleading previous page", () => {
  render(<MemoryRouter initialEntries={["/charts?q=star"]}><Catalog loaderData={{ items: [], nextCursor: null }} /></MemoryRouter>);
  expect(screen.queryByRole("link", { name: "上一页" })).toBeNull();
});

test.each(["grid", "list"])("page three detail roundtrip in %s view preserves the actual previous page", async view => {
  const { Route, Routes } = await import("react-router");
  const base = `/charts?q=star&view=${view}`;
  render(<MemoryRouter initialEntries={[{
    pathname: "/charts",
    search: `?q=star&view=${view}&cursor=page3`,
    state: { publicChartCursors: [base, `${base}&cursor=page2`] },
  }]}>
    <Routes><Route path="/charts" element={<Catalog loaderData={{ items: [chart], nextCursor: null }} />} /><Route path="/charts/:id" element={<Detail loaderData={chart} />} /></Routes>
  </MemoryRouter>);
  fireEvent.click(screen.getByRole("link", { name: /Published title/ }));
  fireEvent.click(await screen.findByRole("link", { name: m.public_chart_back_results() }));
  expect(screen.getByRole("link", { name: m.chart_previous() }).getAttribute("href")).toBe(`${base}&cursor=page2`);
});

test("favorites page three detail roundtrip restores raw private page cursors", async () => {
  const { Route, Routes } = await import("react-router");
  const { PublicChartCard } = await import("@/client/components/public-chart-card");
  const { SocialPager } = await import("@/client/components/social-pager");
  const favorites = <><PublicChartCard chart={chart} /><SocialPager base="/me/favorites" nextCursor={null} /></>;
  render(<MemoryRouter initialEntries={[{ pathname: "/me/favorites", search: "?cursor=page3", state: { socialPageScope: "/me/favorites:", socialCursors: ["", "page2"] } }]}>
    <Routes><Route path="/me/favorites" element={favorites} /><Route path="/charts/:id" element={<Detail loaderData={chart} />} /></Routes>
  </MemoryRouter>);
  fireEvent.click(screen.getByRole("link", { name: /Published title/ }));
  fireEvent.click(await screen.findByRole("link", { name: m.my_favorites() }));
  expect(screen.getByRole("link", { name: m.chart_previous() }).getAttribute("href")).toBe("/me/favorites?cursor=page2");
});

test("public tags link to URL filters as siblings of the card link, without nested anchors", () => {
  render(<MemoryRouter><Catalog loaderData={{ items: [{ ...chart, tags: [{ key: "abc", label: "ＡＢＣ" }] }], nextCursor: null }} /></MemoryRouter>);
  const tag = screen.getByRole("link", { name: "ＡＢＣ" });
  expect(tag.getAttribute("href")).toBe("/charts?tag=abc");
  expect(tag.parentElement?.closest("a")).toBeNull();
});
test("published description and credits render as text and share metadata reads only the snapshot", () => {
  const snapshot = { ...chart, description: "<script>escaped</script>\nPublic description", credits: "Public source", releaseNote: "This version only" };
  render(<MemoryRouter><Detail loaderData={snapshot} /></MemoryRouter>);
  expect(screen.getByText(/<script>escaped<\/script>/)).toBeTruthy(); expect(document.querySelector("script")).toBeNull();
  expect(screen.getByText("Public source")).toBeTruthy(); expect(screen.getByText("This version only")).toBeTruthy();
  const matches = [{ id: "root", loaderData: { origin: "https://community.test" } }];
  const head = detailMeta({ loaderData: snapshot, matches, location: { pathname: "/charts/42" } } as unknown as Parameters<typeof detailMeta>[0]);
  expect(head).toContainEqual({ name: "description", content: "<script>escaped</script> Public description" });
  expect(JSON.stringify(head)).not.toContain("Private artist");
});

test("search identifies a chart publisher, a list creator, and a forum poster by their roles", () => {
  expect(reasonLabel("author", "charts")).toBe("发布者");
  expect(reasonLabel("author", "lists")).toBe("谱单创建者");
  expect(reasonLabel("author", "topics")).toBe("发帖人");
  expect(reasonLabel("artist", "charts")).toBe("曲师");
  expect(reasonLabel("designer", "charts")).toBe("谱师");
});

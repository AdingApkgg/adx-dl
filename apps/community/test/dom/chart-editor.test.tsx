import { QueryClientProvider, dehydrate } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentType } from "react";
import {renderToString} from "react-dom/server";
import {ChartPublication} from "@/client/components/chart-publication";
import { MemoryRouter, createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { m } from "@/paraglide/messages.js";
import ChartDetail from "@/client/routes/chart-detail";
import { authorChartQuery } from "@/client/queries/charts";
import { createApiClient } from "@/shared/api-client";
import type { ChartDto } from "@/shared/charts";
import { makeQueryClient } from "@/shared/query-client";
import type { ImportStore, ImportSnapshot } from "@/client/imports/store";
const scopeFixture = vi.hoisted(() => ({ value: null as {actor: string | null; store: ImportStore; snapshot: ImportSnapshot} | null }));
vi.mock("@/client/imports/provider", () => ({ useImports: () => scopeFixture.value }));
const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", () => ({ getBrowserApi: () => api, getRenderApi: () => api }));
const Page = ChartDetail as unknown as ComponentType<{ params: { id: string }; loaderData: { actor: string; dehydratedState: ReturnType<typeof dehydrate> } }>;
const summary = { title: "Original", artist: "Artist", maidataMd5Base64: "md5", difficulties: [{ difficulty: 4 as const, level: "12", noteCount: 3, durationMs: 5000, previewSupported: true }], warnings: [], audio: null, hasCover: false };
const initial: ChartDto = { description: "", credits: "", tags: [], publication: null, publicationPending: false, id: "chart", title: "Original", artist: "Artist", revision: 2, currentVersionId: "v2", createdAt: "2026-10-10T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z",
  versions: [2, 1].map((ordinal) => ({ id: `v${ordinal}`, ordinal, sourceFileId: `f${ordinal}`, releaseNote: "", sourceSize: 3, summary, createdAt: "2026-10-11T00:00:00.000Z" })) };
class HashWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null; onerror = null;
  postMessage() { queueMicrotask(() => this.onmessage?.({ data: { hash: "a".repeat(64) } })); }
  terminate() {}
}
afterEach(() => { scopeFixture.value = null; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function setup(handler: (path: string, method: string, body: Record<string, unknown>) => Promise<Response> | Response, start = initial, onClient?: (client: ReturnType<typeof makeQueryClient>) => void) {
  const requests: { path: string; method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("Worker", HashWorker);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = { path: new URL(String(input)).pathname, method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : {} };
    if(request.path.endsWith("/fingerprint"))return Response.json({versionId:request.path.split("/").at(-2),source:{sha256:"a".repeat(64),size:3},assets:{maidata:{sha256:"b".repeat(64),size:3,mime:"text/plain"}}});
    requests.push(request); return handler(request.path, request.method, request.body);
  }));
  const client = makeQueryClient(); client.setQueryData(["me"], { id: "alice", status: "active" }); client.setQueryData(authorChartQuery(api, "alice", "chart").queryKey, start);
  onClient?.(client);
  const router = createMemoryRouter([{ path: "/me/charts/:id", element: <QueryClientProvider client={client}><Page params={{ id: "chart" }} loaderData={{ actor: "alice", dehydratedState: dehydrate(client) }} /></QueryClientProvider> }], { initialEntries: ["/me/charts/chart"] });
  render(<RouterProvider router={router} />);
  return requests;
}
const reviewAction = /^检查并(?:发布|更新)$/;
const confirmAction = /^确认(?:发布|更新公开内容)$/;

function openPublicationReview() {
  const section = screen.getByRole("region", { name: "公开发布" });
  fireEvent.click(within(section).getByRole("button", { name: reviewAction }));
  return section;
}

test("publishing opens a separate review and writes only after explicit confirmation", () => {
  const requests = setup(() => Response.json({ ...initial, publication: null, publicationPending: false }));
  const section = screen.getByRole("region", { name: "公开发布" });
  expect(within(section).queryByRole("combobox")).toBeNull();
  expect(within(section).queryByRole("button", { name: confirmAction })).toBeNull();
  openPublicationReview();
  expect(within(section).getByText(m.chart_publication_package())).toBeTruthy();
  expect(requests.some((row) => row.method === "PUT")).toBe(false);
  fireEvent.click(within(section).getByRole("button", { name: "取消" }));
  expect(within(section).queryByRole("combobox")).toBeNull();
  expect(requests.some((row) => row.method === "PUT")).toBe(false);
});

function choosePublication() {
  const section = openPublicationReview();
  fireEvent.click(within(section).getByRole("button", { name: confirmAction }));
  return section;
}
const publication = { description: "", credits: "", tags: [], releaseNote: "", versionId: "v1", title: "Original", artist: "Artist", publishedAt: initial.createdAt, updatedAt: initial.updatedAt };
test("lost publication response reconciles durable snapshot without replaying PUT", async () => {
  let actual = { ...initial, publication: null, publicationPending: false } as ChartDto;
  const requests = setup((_path, method) => {
    if (method === "PUT") { actual = { ...initial, revision: 3, publication: { ...publication, versionId: initial.currentVersionId }, publicationPending: false }; throw new TypeError("Lost"); }
    return Response.json(actual);
  });
  choosePublication();
  await screen.findByText("发布成功。");
  expect(requests.filter(row => row.method === "PUT")).toEqual([{ path: "/api/v1/me/charts/chart/publication", method: "PUT", body: { expectedRevision: 2, versionId: "v2", confirmOriginalArchive: true } }]);
  expect(requests.filter(row => row.method === "GET").length).toBeGreaterThan(0);
});
test.each([true, undefined])("pending or missing durable flag (%s) cannot report success and requires a read before explicit retry", async (publicationPending) => {
  let actual: ChartDto = { ...initial, publication, publicationPending };
  const requests = setup((_path, method) => {
    if (method === "PUT") throw new TypeError("Lost before durable journal");
    return Response.json(actual);
  });
  const section = choosePublication();
  await within(section).findByRole("button", { name: "检查发布状态" });
  await waitFor(() => expect((within(section).getByRole("button", { name: "检查发布状态" }) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByText("发布成功。")).toBeNull();
  expect(within(section).queryByRole("button", { name: confirmAction })).toBeNull();
  actual = { ...initial, revision: 3, publication: null, publicationPending: false };
  fireEvent.click(within(section).getByRole("button", { name: "检查发布状态" }));
  await within(section).findByRole("button", { name: "核对最新内容" });
  expect(within(section).queryByRole("button", { name: confirmAction })).toBeNull();
  fireEvent.click(within(section).getByRole("button", { name: "核对最新内容" }));
  expect(within(section).queryByRole("combobox")).toBeNull();
  expect(requests.filter(row => row.method === "PUT")).toHaveLength(1);
  fireEvent.click(within(section).getByRole("button", { name: confirmAction }));
  await waitFor(() => expect(requests.filter(row => row.method === "PUT")).toHaveLength(2));
  expect(requests.filter(row => row.method === "PUT")[1]?.body.expectedRevision).toBe(3);
});
test("later concurrent publication returned from mutation is never mistaken for requested snapshot", async () => {
  setup(() => Response.json({ ...initial, revision: 4, publication: { ...publication, title: "Concurrent title" }, publicationPending: false }));
  choosePublication();
  await waitFor(() => expect(screen.getAllByText("Concurrent title · Artist")
    .some((element) => element.closest("details") === null)).toBe(true));
  expect(screen.queryByText("发布成功。")).toBeNull();
});
test("withdrawal uses the current revision and requires confirmation", async () => {
  const requests = setup((_path, method) => Response.json(method === "DELETE" ? { ...initial, revision: 4, publication: null, publicationPending: false } : { ...initial, revision: 3, publication, publicationPending: false }), { ...initial, revision: 3, publication, publicationPending: false });
  fireEvent.click(screen.getByRole("button", { name: "撤回公开" }));
  expect(requests.filter(row => row.method === "DELETE")).toHaveLength(0);
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "确认撤回" }));
  await screen.findByText("已撤回公开。");
  expect(requests.filter(row => row.method === "DELETE")).toEqual([{ path: "/api/v1/me/charts/chart/publication", method: "DELETE", body: { expectedRevision: 3 } }]);
});
test("failed withdrawal with pending journal does not report withdrawal or replay DELETE", async () => {
  const requests = setup((_path, method) => {
    if (method === "DELETE") throw new TypeError("Journal unavailable");
    return Response.json({ ...initial, revision: 4, publication: null, publicationPending: true });
  }, { ...initial, revision: 3, publication, publicationPending: false });
  fireEvent.click(screen.getByRole("button", { name: "撤回公开" }));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "确认撤回" }));
  await screen.findByRole("button", { name: "检查发布状态" });
  expect(screen.queryByText("已撤回公开。")).toBeNull();
  expect(requests.filter(row => row.method === "DELETE")).toHaveLength(1);
});

test("a pending 2xx publication is not success until explicit GET confirms the exact durable target", async () => {
  const requests = setup((_path, method) => Response.json({ ...initial, revision: 3, publication: { ...publication, versionId: initial.currentVersionId }, publicationPending: method === "PUT" }));
  const section = choosePublication();
  await within(section).findByRole("button", { name: "检查发布状态" });
  await waitFor(() => expect((within(section).getByRole("button", { name: "检查发布状态" }) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByText("发布成功。")).toBeNull();
  fireEvent.click(within(section).getByRole("button", { name: "检查发布状态" }));
  await screen.findByText("发布成功。");
  expect(requests.filter(row => row.method === "PUT")).toHaveLength(1);
});
test("lost withdrawal response reads durable absence without replaying DELETE", async () => {
  const requests = setup((_path, method) => {
    if (method === "DELETE") throw new TypeError("Response lost");
    return Response.json({ ...initial, revision: 4, publication: null, publicationPending: false });
  }, { ...initial, revision: 3, publication, publicationPending: false });
  fireEvent.click(screen.getByRole("button", { name: "撤回公开" }));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "确认撤回" }));
  await screen.findByText("已撤回公开。");
  expect(requests.filter(row => row.method === "DELETE")).toHaveLength(1);
});

test("published state names the published ordinal and distinguishes private changes before an explicit update", async () => {
  const start = { ...initial, revision: 3, publication, publicationPending: false };
  let actual = start;
  const requests = setup((_path, method, body) => {
    if (method === "PUT") actual = { ...start, revision: 4, publication: { ...publication, versionId: String(body.versionId) } };
    return Response.json(actual);
  }, start);
  const section = screen.getByRole("region", { name: "公开发布" });
  expect(within(section).getByText("已公开", { exact: true })).toBeTruthy();
  expect(within(section).getByText("当前公开：版本 1")).toBeTruthy();
  expect(within(section).getByText("私有草稿与公开内容不同；编辑不会自动发布。")).toBeTruthy();
  expect(within(section).queryByRole("button", { name: confirmAction })).toBeNull();
  openPublicationReview();
  expect(requests.filter(row => row.method === "PUT")).toHaveLength(0);
  fireEvent.click(within(section).getByRole("button", { name: "确认更新公开内容" }));
  await within(section).findByText("发布成功。");
  expect(requests.filter(row => row.method === "PUT")).toEqual([{ path: "/api/v1/me/charts/chart/publication", method: "PUT", body: { expectedRevision: 3, versionId: "v2", confirmOriginalArchive: true } }]);
  expect(within(section).getByText("当前公开：版本 2")).toBeTruthy();
  expect(within(section).queryByText("私有草稿与公开内容不同；编辑不会自动发布。")).toBeNull();
});
test("a private metadata change is distinguished from the published snapshot even on the same version", () => {
  const start = { ...initial, currentVersionId: "v1", title: "Saved private edit", publication, publicationPending: false };
  setup(() => Response.json(start), start);
  const section = screen.getByRole("region", { name: "公开发布" });
  expect(within(section).getByText("Original · Artist")).toBeTruthy();
  expect(within(section).getByText("私有草稿与公开内容不同；编辑不会自动发布。")).toBeTruthy();
});
test("an unchanged published version does not claim unpublished changes", () => {
  const start = { ...initial, currentVersionId: "v1", publication, publicationPending: false };
  setup(() => Response.json(start), start);
  const section = screen.getByRole("region", { name: "公开发布" });
  expect(within(section).getByText("已公开", { exact: true })).toBeTruthy();
  expect(within(section).queryByText("私有草稿与公开内容不同；编辑不会自动发布。")).toBeNull();
});
test.each([true, undefined])("uncertain publication durability (%s) is labelled pending and only allows checking state", (publicationPending) => {
  const start = { ...initial, publication, publicationPending };
  setup(() => Response.json(start), start);
  const section = screen.getByRole("region", { name: "公开发布" });
  expect(within(section).getByText("公开状态待确认", { exact: true })).toBeTruthy();
  expect(within(section).queryByText("已公开", { exact: true })).toBeNull();
  expect(within(section).queryByText("当前公开：版本 1")).toBeNull();
  expect(within(section).queryByRole("combobox")).toBeNull();
  expect(within(section).queryByRole("button", { name: reviewAction })).toBeNull();
  expect(within(section).getByRole("button", { name: "检查发布状态" })).toBeTruthy();
});

test.each(["publish", "withdraw"])("%s response and follow-up read both lost: publication remains uncertain without replay", async action => {
  const start = action === "withdraw" ? { ...initial, publication, publicationPending: false } : initial;
  const requests = setup(() => { throw new TypeError("Response lost"); }, start);
  const section = screen.getByRole("region", { name: "公开发布" });
  if (action === "publish") choosePublication();
  else {
    fireEvent.click(within(section).getByRole("button", { name: "撤回公开" }));
    fireEvent.click(within(screen.getByRole("alertdialog", { name: m.chart_publication_withdraw() })).getByRole("button", { name: "确认撤回" }));
  }
  await within(section).findByText("公开状态待确认", { exact: true });
  await waitFor(() => expect((within(action === "withdraw" ? screen.getByRole("alertdialog") : section).getByRole("button", { name: "检查发布状态" }) as HTMLButtonElement).disabled).toBe(false));
  expect(within(section).queryByText("已公开", { exact: true })).toBeNull();
  expect(within(section).queryByText("私有草稿", { exact: true })).toBeNull();
  expect(within(section).queryByText("当前公开：版本 1")).toBeNull();
  expect(within(section).queryByText("发布成功。")).toBeNull();
  expect(within(section).queryByText("已撤回公开。")).toBeNull();
  if (action === "publish") expect(within(section).queryByRole("button", { name: confirmAction })).toBeNull();
  else expect((within(screen.getByRole("alertdialog")).getByRole("button", { name: "确认撤回" }) as HTMLButtonElement).disabled).toBe(true);
  expect(requests.filter(row => row.method === (action === "publish" ? "PUT" : "DELETE"))).toHaveLength(1);
  expect(requests.filter(row => row.method === "GET")).toHaveLength(1);
});

test("publication comparison reads public metadata from its snapshot and checks the full intended metadata after response loss", async () => {
  const start = { ...initial, description: "Private description", credits: "Private credits", tags: [{ key: "new", label: "New" }],
    versions: initial.versions.map(version => ({ ...version, releaseNote: "Private note" })), publication: { ...publication, description: "Public description", releaseNote: "Public note" } };
  setup((_path, method) => {
    if (method === "PUT") throw new TypeError("Lost");
    return Response.json({ ...start, revision: 4, publication: { ...publication, description: "Concurrent description", credits: "Private credits", tags: start.tags, releaseNote: "Private note" }, publicationPending: false });
  }, start);
  const section = openPublicationReview();
  expect(within(section).getByText("Public description")).toBeTruthy(); expect(within(section).getByText("Private description")).toBeTruthy();
  fireEvent.click(within(section).getByRole("button", { name: /^确认(?:发布|更新公开内容)$/ }));
  await within(section).findByText("Concurrent description");
  expect(within(section).queryByText("发布成功。")).toBeNull();
});

test("server-rendered publication controls wait for hydration before accepting a version choice",()=>{
 const markup=renderToString(<MemoryRouter><ChartPublication chart={initial} busy={false} setBusy={()=>{}} refresh={async()=>{}}/></MemoryRouter>),host=document.createElement("div");host.innerHTML=markup;
 expect((host.querySelector('button[data-variant="default"]') as HTMLButtonElement).disabled).toBe(true);
 expect(host.querySelector("select")).toBeNull();
});

test.each([{id:"bob",status:"active"},{id:"alice",status:"pending_deletion"}])("UX regression: identity or status change immediately removes cached private detail (%s)", async next => {
  let client!: ReturnType<typeof makeQueryClient>;
  setup(() => Response.json(initial), initial, value => { client=value; });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Original");
  act(() => { client.setQueryData(["me"],next); });
  await waitFor(() => expect(screen.queryByRole("heading", { level: 1 })).toBeNull());
  expect(document.body.textContent).not.toContain("Original");
  await waitFor(() => expect(client.getQueryCache().getAll().filter(q=>(q.state.data as {id?:string}|undefined)?.id===initial.id).length).toBe(0));
});
test("UX regression: an explicit private-read permission failure removes stale metadata", async () => {
  let client!: ReturnType<typeof makeQueryClient>, deny=false;
  setup(() => deny ? Response.json({error:{code:"FORBIDDEN",message:"Forbidden"}},{status:403}) : Response.json(initial), initial, value=>{client=value;client.setQueryDefaults(["me"],{retry:false});});
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Original");
  deny=true;await act(async()=>{await client.invalidateQueries({predicate:q=>(q.state.data as {id?:string}|undefined)?.id===initial.id});});
  await waitFor(() => expect(screen.queryByRole("heading", { level: 1 })).toBeNull());
  expect(document.body.textContent).not.toContain("Original");
});
test("UX regression: a temporary read failure keeps authorized chart details", async () => {
  let client!: ReturnType<typeof makeQueryClient>, fail=false;
  setup(() => fail ? Response.json({error:{code:"INTERNAL_ERROR",message:"Temporary"}},{status:500}) : Response.json(initial), initial, value=>{client=value;client.setQueryDefaults(["me"],{retry:false});});
  const title = screen.getByRole("heading", { level: 1 });
  fail=true;await act(async()=>{await client.invalidateQueries({predicate:q=>(q.state.data as {id?:string}|undefined)?.id===initial.id});});
  await waitFor(()=>expect(screen.getAllByRole("alert").length).toBeGreaterThan(0));expect(screen.getByRole("heading", { level: 1 })).toBe(title);
});
test("UX regression: failed withdrawal exposes the recovery action inside the active modal", async () => {
  const start={...initial,publication,publicationPending:false};const requests=setup(()=>{throw new TypeError("Response lost");},start);
  fireEvent.click(screen.getByRole("button",{name:m.chart_publication_withdraw()}));
  const dialog=await screen.findByRole("alertdialog",{name:m.chart_publication_withdraw()});fireEvent.click(within(dialog).getByRole("button",{name:m.chart_publication_withdraw_confirm()}));
  await within(dialog).findByRole("button",{name:m.chart_publication_check()});expect(within(dialog).getByRole("alert")).toBeTruthy();
  expect(requests.filter(r=>r.method==="DELETE")).toHaveLength(1);
});
test("UX regression: a failed deletion explains the error inside its modal", async () => {
  setup((_path,method)=>method==="DELETE"?Response.json({error:{code:"CHART_CHANGED",message:"Changed"}},{status:409}):Response.json(initial));
  fireEvent.click(screen.getByRole("button",{name:m.chart_delete()}));const dialog=await screen.findByRole("alertdialog",{name:m.chart_delete_confirm()});fireEvent.click(within(dialog).getByRole("button",{name:m.chart_delete()}));
  await within(dialog).findByRole("alert");expect(screen.getByRole("alertdialog")).toBe(dialog);
});

test("chart detail links to a local replacement draft and exposes no legacy upload controls", () => {
  const requests = setup(() => Response.json(initial));
  expect(screen.getByRole("link", { name: m.local_chart_draft_replace() }).getAttribute("href")).toBe("/me/charts/new?chart=chart");
  expect(screen.queryByLabelText(m.chart_choose_zip())).toBeNull();
  expect(screen.queryByRole("region", { name: m.chart_versions() })).toBeNull();
  expect(requests.filter(row => row.method !== "GET")).toHaveLength(0);
});

test("UX withdrawal focus: successful withdrawal returns to the stable publication region",async()=>{
 const start={...initial,publication,publicationPending:false};let actual=start as ChartDto;
 setup((_path,method)=>{if(method==="DELETE")actual={...initial,revision:4,publication:null,publicationPending:false};return Response.json(actual);},start);
 const section=screen.getByRole("region",{name:m.chart_publication()}),trigger=within(section).getByRole("button",{name:m.chart_publication_withdraw()});trigger.focus();fireEvent.click(trigger);
 fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:m.chart_publication_withdraw_confirm()}));
 await screen.findByText(m.chart_publication_withdrawn());await waitFor(()=>expect(document.activeElement).toBe(section));expect(trigger.isConnected).toBe(false);
});

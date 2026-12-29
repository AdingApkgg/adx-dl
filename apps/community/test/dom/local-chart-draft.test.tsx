import { dehydrate, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { m } from "@/paraglide/messages.js";
import type { LocalChartDraft } from "@/client/author/local-draft";
import type { PreparedLocalChartFiles } from "@/client/lib/local-chart-inspection";
import ChartNew from "@/client/routes/chart-new";
import { createApiClient } from "@/shared/api-client";
import { makeQueryClient } from "@/shared/query-client";
import { publicationWaiter, readPublicationWait } from "@/client/queries/publication-wait";

const storage = vi.hoisted(() => new Map<string, LocalChartDraft>());
const inspect = vi.hoisted(() => vi.fn(async () => ({ title: "Inspected title", artist: "Inspected artist" })));
const unpack = vi.hoisted(() => vi.fn<(file: File, signal: AbortSignal) => Promise<PreparedLocalChartFiles>>());
vi.mock("@/client/author/local-drafts-db", () => ({
  getLocalDraft: async (owner: string, id: string) => storage.get(`${owner}/${id}`),
  saveLocalDraft: async (owner: string, draft: LocalChartDraft) => {
    const saved = { ...draft, revision: draft.revision + 1 };
    storage.set(`${owner}/${draft.id}`, saved);
    return saved;
  },
  removeLocalDraft: async (owner: string, draft: LocalChartDraft) => storage.delete(`${owner}/${draft.id}`),
}));
vi.mock("@/client/lib/local-chart-inspection", () => ({ inspectLocalChart: inspect, prepareLocalChartFiles: unpack }));

const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", () => ({ getBrowserApi: () => api, getRenderApi: () => api }));
const Page = ChartNew as unknown as ComponentType<{ loaderData: { actor: string; dehydratedState: ReturnType<typeof dehydrate> } }>;
const sessionId = "da595ab5-5046-4e40-8322-f886ed04dd3e";
const existing = { path: "chart/maidata.txt", sha256: "ab".repeat(32), body: new Blob(["&inote_4=(120){4}1,E"]) };
const missing = { path: "chart/song.wav", sha256: "f1".repeat(32), body: new Blob(["loose audio file"]) };
const extracted = { archiveSha256: "13".repeat(32), sourceSize: 7, files: [existing, missing] };
const expectedManifest = extracted.files.map(({ path, sha256, body }) => ({ path, sha256, size: body.size }));
const published = { id: "published", publicId: "42", revision: 1 };
const alreadyPublished = () => Response.json({ mode: "published", result: published });
const signed = {
  sha256: missing.sha256,
  url: `https://s3.us-west-004.backblazeb2.com/adxc-files/chart-staging/${sessionId}/${missing.sha256}?X-Amz-Signature=signed`,
  headers: {
    "content-type": "application/octet-stream", "content-disposition": "attachment", "cache-control": "no-store",
    "x-amz-checksum-sha256": Buffer.from(missing.sha256, "hex").toString("base64"),
  },
};
const direct = (uploads = [signed]) => Response.json({ mode: "direct", sessionId, uploads });
beforeEach(() => unpack.mockResolvedValue(extracted));
afterEach(() => { storage.clear(); inspect.mockClear(); unpack.mockReset(); vi.unstubAllGlobals(); });

type RequestHandler = (request: RequestInit) => Promise<Response> | Response;

function setup(prepare: RequestHandler, entry = "/me/charts/new", ownerId = "alice",
  { complete, upload }: { complete?: RequestHandler; upload?: RequestHandler } = {},
) {
  const me = { id: ownerId, status: "active" };
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "https://community.test");
    const path = url.pathname;
    if (path === "/api/v1/me") return Response.json(me);
    if (path === "/api/v1/me/charts/publish/prepare" && init) return prepare(init);
    if (path === "/api/v1/me/charts/publish/complete" && init && complete) return complete(init);
    if (url.href === signed.url && init && upload) return upload(init);
    throw new Error(`Unexpected path ${path}`);
  });
  vi.stubGlobal("fetch", fetch);
  const client = makeQueryClient();
  client.setQueryData(["me"], me);
  const router = createMemoryRouter([
    { path: "/me/charts/new", element: <QueryClientProvider client={client}><Page loaderData={{ actor: ownerId, dehydratedState: dehydrate(client) }} /></QueryClientProvider> },
    { path: "/me/charts/:id", element: <h1>Author chart</h1> },
  ], { initialEntries: [entry] });
  return { fetch, router, ...render(<RouterProvider router={router} />) };
}

async function chooseArchive() {
  const input = await screen.findByLabelText(m.chart_choose_zip(), { selector: 'input[type="file"]' });
  fireEvent.change(input, { target: { files: [new File(["fixture"], "local-chart.adx")] } });
  await screen.findByText(/local-chart\.adx/);
}

async function saveDraft(router: ReturnType<typeof createMemoryRouter>) {
  await chooseArchive();
  fireEvent.change(screen.getByRole("textbox", { name: m.chart_title_label() }), { target: { value: "My local chart" } });
  fireEvent.click(screen.getByRole("button", { name: m.local_chart_draft_save() }));
  await waitFor(() => {
    expect(router.state.location.search).toMatch(/^\?draft=/);
    expect(router.state.navigation.state).toBe("idle");
  });
  await screen.findByText(m.local_chart_draft_saved());
}

async function openPublishReview() {
  const button = await waitFor(() => {
    const control = screen.getByRole<HTMLButtonElement>("button", { name: m.chart_publication() });
    expect(control.disabled).toBe(false);
    return control;
  });
  fireEvent.click(button);
  return screen.findByRole("alertdialog");
}

async function confirmPublish() {
  const dialog = await openPublishReview();
  fireEvent.click(within(dialog).getByRole("button", { name: m.chart_publication_confirm() }));
}

function publication(request: RequestInit) {
  const serialized = String(request.body);
  const { input, ...manifest } = JSON.parse(serialized) as {
    input: { draftId: string; title: string; artist: string };
    archiveSha256: string;
    files: typeof expectedManifest;
  };
  return { payload: input, serialized, manifest };
}

test("a restored draft sends only metadata to the site and only missing loose bytes to B2 after confirmation", async () => {
  const publish = vi.fn(() => direct());
  const sent = Promise.withResolvers<Response>(), completed = Promise.withResolvers<Response>();
  const upload = vi.fn((_request: RequestInit) => sent.promise);
  const complete = vi.fn((_request: RequestInit) => completed.promise);
  const first = setup(publish);
  await saveDraft(first.router);
  const entry = first.router.state.location.pathname + first.router.state.location.search;
  expect(first.fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  first.unmount();

  const other = setup(publish, entry, "bob");
  await screen.findByText(m.local_chart_draft_missing());
  other.unmount();

  const reloaded = setup(publish, entry, "alice", { complete, upload });
  await screen.findByText(/local-chart\.adx/);
  expect((screen.getByRole("textbox", { name: m.chart_title_label() }) as HTMLInputElement).value).toBe("My local chart");
  const review = await openPublishReview();
  fireEvent.click(within(review).getByRole("button", { name: m.dash_cancel() }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(publish).toHaveBeenCalledTimes(0);
  expect(unpack).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
  await confirmPublish();
  await screen.findByText(m.ui_author_draft_upload_files({ completed: 0, total: 1 }));
  expect(unpack.mock.calls[0]?.[0].name).toBe("local-chart.adx");
  expect(upload).toHaveBeenCalledWith(expect.objectContaining({ method: "PUT", body: missing.body, credentials: "omit", redirect: "error", headers: signed.headers }));
  expect(upload).toHaveBeenCalledTimes(1);
  expect(complete).not.toHaveBeenCalled();
  sent.resolve(new Response(null, { status: 200 }));
  await screen.findByText(m.ui_author_draft_verify());
  expect(complete).toHaveBeenCalledWith(expect.objectContaining({ body: JSON.stringify({ sessionId }) }));
  completed.resolve(Response.json(published));
  await screen.findByRole("heading", { name: "Author chart" });
  const init = reloaded.fetch.mock.calls.find(([, request]) => request?.method === "POST")?.[1];
  const request = publication(init!);
  expect(request.manifest).toEqual({ archiveSha256: extracted.archiveSha256, files: expectedManifest });
  expect(request.payload.title).toBe("My local chart");
  expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("alice");
  expect(storage.size).toBe(0);
});

function maintenance() {
  return Response.json({ mode: "waiting", reason: "STORAGE_MAINTENANCE" }, { status: 202, headers: { "Retry-After": "3" } });
}

test("backup waits expire across phone suspension and ignore unexpected responses", async () => {
  expect((await readPublicationWait(maintenance())).seconds).toBe(3);
  await expect(readPublicationWait(Response.json({ mode: "waiting", reason: "OTHER" }, { status: 202 })))
    .rejects.toMatchObject({ code: "CHART_PUBLISH_RESPONSE_INVALID" });
  vi.useFakeTimers();
  try {
    const wait = publicationWaiter(new AbortController().signal);
    const result = expect(wait(3)).rejects.toMatchObject({ code: "CHART_BACKUP_WAIT_EXPIRED" });
    vi.setSystemTime(Date.now() + 360_000);
    await vi.advanceTimersByTimeAsync(4000);
    await result;
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("an unrelated 503 never retries a publication or discards its draft", async () => {
  const prepare = vi.fn(() => Response.json({ error: { code: "STORAGE_UNAVAILABLE" } }, { status: 503 }));
  setup(prepare);
  await chooseArchive();
  await confirmPublish();
  await screen.findByText(m.local_chart_draft_publish_retry());
  expect(prepare).toHaveBeenCalledTimes(1);
  expect([...storage.values()][0]?.submitted).toBe(true);
});

test("backup at either publication step resumes the same request and never uploads a second time", async () => {
  const prepare = vi.fn((_: RequestInit) => direct()).mockImplementationOnce(maintenance);
  const upload = vi.fn(() => new Response(null, { status: 200 }));
  const complete = vi.fn((_: RequestInit) => Response.json(published)).mockImplementationOnce(maintenance);
  setup(prepare, "/me/charts/new", "alice", { complete, upload });
  await chooseArchive();
  await confirmPublish();
  await screen.findByText(m.ui_author_draft_backup_wait());
  expect([...storage.values()][0]?.submitted).toBe(true);
  expect(upload).not.toHaveBeenCalled();
  await waitFor(() => expect(complete).toHaveBeenCalledTimes(1), { timeout: 5500 });
  await screen.findByText(m.ui_author_draft_backup_wait());
  expect(storage.size).toBe(1);
  await screen.findByRole("heading", { name: "Author chart" }, { timeout: 5500 });
  for (const call of [prepare, complete]) {
    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[1]![0].body).toBe(call.mock.calls[0]![0].body);
    expect(new Headers(call.mock.calls[1]![0].headers).get("X-AstroDX-Actor")).toBe("alice");
  }
  expect(upload).toHaveBeenCalledTimes(1);
  expect(unpack).toHaveBeenCalledTimes(1);
  expect(storage.size).toBe(0);
}, 15000);

test("leaving during a backup cancels the wait and preserves the submitted local draft", async () => {
  const prepare = vi.fn((_: RequestInit) => maintenance());
  const view = setup(prepare);
  await chooseArchive();
  await confirmPublish();
  await screen.findByText(m.ui_author_draft_backup_wait());
  view.unmount();
  expect(prepare.mock.calls[0]![0].signal?.aborted).toBe(true);
  expect([...storage.values()][0]?.submitted).toBe(true);
  expect(prepare).toHaveBeenCalledTimes(1);
});

test("a mixed plan with an unapproved upload URL sends no chart bytes", async () => {
  const unapproved = {
    sha256: existing.sha256,
    url: signed.url.replace("s3.us-west-004.backblazeb2.com", "unapproved.example").replace(missing.sha256, existing.sha256),
    headers: { ...signed.headers, "x-amz-checksum-sha256": Buffer.from(existing.sha256, "hex").toString("base64") },
  };
  const upload = vi.fn(() => new Response());
  const complete = vi.fn(() => Response.json(published));
  const view = setup(() => direct([signed, unapproved]), "/me/charts/new", "alice", { upload, complete });
  await chooseArchive();
  await confirmPublish();
  await screen.findByText(m.local_chart_draft_publish_retry());
  expect(view.fetch.mock.calls.some(([, request]) => request?.method === "PUT")).toBe(false);
  expect(complete).not.toHaveBeenCalled();
});

test("a single dropped archive can be published without manually saving a draft", async () => {
  let checkpoint: LocalChartDraft | undefined;
  const publish = vi.fn((request: RequestInit) => {
    checkpoint = storage.get(`alice/${publication(request).payload.draftId}`);
    return alreadyPublished();
  });
  const view = setup(publish);
  const dropTarget = await screen.findByRole("group", { name: m.chart_choose_zip() });
  const archive = new File(["fixture"], "dropped-chart.ZIP");
  const drop = (files: File[]) => fireEvent.drop(dropTarget, { dataTransfer: { types: ["Files"], files } });

  drop([archive, new File(["another"], "another.zip")]);
  expect(await screen.findByText(m.ui_author_archive_drop_invalid())).toBeTruthy();
  expect(inspect).not.toHaveBeenCalled();
  drop([archive]);
  await screen.findByText("dropped-chart.ZIP");
  expect(screen.queryByText(m.ui_author_archive_drop_invalid())).toBeNull();
  expect(inspect).toHaveBeenCalledWith(archive, expect.any(AbortSignal));

  const dialog = await openPublishReview();
  expect(within(dialog).getByText("Inspected title")).toBeTruthy();
  expect(within(dialog).getByText("dropped-chart.ZIP")).toBeTruthy();
  expect(storage.size).toBe(0);
  expect(publish).not.toHaveBeenCalled();
  expect(unpack).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole("button", { name: m.chart_publication_confirm() }));
  await screen.findByRole("heading", { name: "Author chart" });
  expect(publish).toHaveBeenCalledTimes(1);
  const request = publication(publish.mock.calls[0]![0]);
  expect(request.payload).toMatchObject({ title: "Inspected title", artist: "Inspected artist" });
  expect(unpack).toHaveBeenCalledWith(archive, expect.any(AbortSignal));
  expect(checkpoint).toMatchObject({ id: request.payload.draftId, submitted: true, revision: 1 });
  expect(view.router.state.location.hash).toBe("#publication");
  expect(storage.size).toBe(0);
});

test("an ambiguous first publish keeps a reloadable draft and replays the original payload", async () => {
  const publish = vi.fn((_: RequestInit) => alreadyPublished()).mockImplementationOnce(() => direct([]));
  const complete = vi.fn((_: RequestInit) => { throw new TypeError("Response lost"); });
  const initial = setup(publish, "/me/charts/new", "alice", { complete });
  await chooseArchive();
  await confirmPublish();
  await screen.findByText(m.local_chart_draft_publish_retry());
  expect(complete).toHaveBeenCalledTimes(1);
  const first = publication(publish.mock.calls[0]![0]);
  await waitFor(() => expect(initial.router.state.location.search).toBe(`?draft=${first.payload.draftId}`));
  const entry = initial.router.state.location.pathname + initial.router.state.location.search;
  initial.unmount();

  setup(publish, entry);
  await screen.findByText(m.local_chart_draft_publish_retry());
  expect(screen.getByRole("textbox", { name: m.chart_title_label() }).closest("fieldset")?.disabled).toBe(true);
  expect(storage.size).toBe(1);
  expect(publish).toHaveBeenCalledTimes(1);
  await confirmPublish();
  await screen.findByRole("heading", { name: "Author chart" });
  expect(publish).toHaveBeenCalledTimes(2);
  const retry = publication(publish.mock.calls[1]![0]);
  expect(retry.serialized).toBe(first.serialized);
  expect(unpack.mock.calls[1]?.[0]).toBe(unpack.mock.calls[0]?.[0]);
  expect(storage.size).toBe(0);
});

test("an official notation rejection explains why publishing was blocked and leaves the draft editable", async () => {
  const complete = vi.fn(() => Response.json({
    error: { code: "CHART_OFFICIAL_NOTATION", message: "Publication blocked" },
  }, { status: 422 }));
  const view = setup(() => direct([]), "/me/charts/new", "alice", { complete });

  await chooseArchive();
  await confirmPublish();

  const alert = await screen.findByText("检测到与官方谱面一致的难度，无法发布。请更换为自制谱面。");
  expect(alert.closest('[role="alert"]')).not.toBeNull();
  const [saved] = storage.values();
  expect(saved?.submitted).toBe(false);
  expect(view.router.state.location.search).toBe(`?draft=${saved?.id}`);
  expect(screen.getByRole("textbox", { name: m.chart_title_label() }).closest("fieldset")?.disabled).toBe(false);
  expect(complete).toHaveBeenCalledTimes(1);
});

test("a known first publish rejection returns an editable local draft that can be retried", async () => {
  const publish = vi.fn((_: RequestInit) => alreadyPublished());
  publish.mockImplementationOnce(() => Response.json({ error: { code: "FILE_TOO_LARGE", message: "File too large" } }, { status: 422 }));
  const initial = setup(publish);
  await chooseArchive();
  await confirmPublish();
  const first = await waitFor(() => {
    expect(publish).toHaveBeenCalledTimes(1);
    return publication(publish.mock.calls[0]![0]);
  });
  await waitFor(() => expect(initial.router.state.location.search).toBe(`?draft=${first.payload.draftId}`));
  expect(await screen.findByText(m.chart_error_size())).toBeTruthy();
  expect(storage.get(`alice/${first.payload.draftId}`)?.submitted).toBe(false);
  const entry = initial.router.state.location.pathname + initial.router.state.location.search;
  initial.unmount();

  setup(publish, entry);
  await screen.findByText("local-chart.adx");
  const title = screen.getByRole<HTMLInputElement>("textbox", { name: m.chart_title_label() });
  expect(title.closest("fieldset")?.disabled).toBe(false);
  fireEvent.change(title, { target: { value: "Corrected title" } });
  await confirmPublish();
  await screen.findByRole("heading", { name: "Author chart" });
  expect(publish).toHaveBeenCalledTimes(2);
  const retry = publication(publish.mock.calls[1]![0]);
  expect(retry.payload).toMatchObject({ draftId: first.payload.draftId, title: "Corrected title" });
  expect(storage.size).toBe(0);
});

// Use the same analysis as the worker. Archive round trips run separately with real workers.
vi.mock("@/client/author/use-studio-analysis", async () => {
  const { analyzeStudio } = await import("@/client/author/studio-analysis");
  return { useStudioAnalysis: (source: string) => ({ pending: false, analysis: analyzeStudio(source), analyzedSource: source }) };
});
vi.mock("@/client/components/studio-player", () => ({ StudioPlayer: () => null }));
vi.mock("@/client/author/studio-files", async importOriginal => ({
  ...await importOriginal<typeof import("@/client/author/studio-files")>(),
  packStudioArchive: async (source: string) => new File([source], "chart.zip"),
}));

test("studio saves even unfinished simai locally, restores it, and publishes only the applied score after review", async () => {
  const publish = vi.fn((_: RequestInit) => alreadyPublished());
  const original = setup(publish, "/me/charts/new?studio=1");
  const source = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: m.studio_source() }, { timeout: 4000 });
  const broken = "&title=Draft A\n&artist=Artist A\n&inote_5=(120){8}1,9,3,E";
  fireEvent.click(screen.getByRole("button", { name: m.studio_raw() }));
  fireEvent.change(source, { target: { value: broken } });
  fireEvent.click(screen.getByText(new RegExp(m.studio_lane_invalid())));
  expect(source.selectionStart).toBe(broken.indexOf("9"));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: m.studio_apply() }).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: m.chart_publication() })).toBeNull();
  fireEvent.keyDown(source, { ctrlKey: true, key: "s" });
  await waitFor(() => expect(original.router.state.location.search).toMatch(/^\?draft=/));
  expect([...storage.values()][0].studio?.source).toBe(broken);
  expect(original.fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  const entry = original.router.state.location.pathname + original.router.state.location.search;
  original.unmount();

  const view = setup(publish, entry);
  const restored = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: m.studio_source() });
  expect(restored.value).toBe("(120){8}1,9,3,E");
  fireEvent.click(screen.getByRole("button", { name: m.studio_raw() }));
  expect(restored.value).toBe(broken);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(m.studio_open());
  const fixed = broken.replace("9", "2");
  fireEvent.change(restored, { target: { value: fixed } });
  fireEvent.click(screen.getByRole("button", { name: m.studio_apply() }));
  await screen.findByText("chart.zip");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(m.chart_new());
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: m.chart_title_label() }).value).toBe("Draft A");
  expect(view.fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  await confirmPublish();
  await screen.findByRole("heading", { name: "Author chart" });
  expect(await unpack.mock.calls[0][0].text()).toBe(fixed);
  expect(publication(publish.mock.calls[0][0]).payload).toMatchObject({ title: "Draft A", artist: "Artist A" });
  expect(storage.size).toBe(0);
});

test("grid edits, undo and difficulty creation preserve existing notation", async () => {
  setup(alreadyPublished);
  fireEvent.click(await screen.findByRole("button", { name: m.studio_open() }));
  const source = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: m.studio_source() });
  const original = source.value;
  fireEvent.click(screen.getByRole("button", { name: m.studio_grid() }));
  fireEvent.click(screen.getByRole("button", { name: "Hold" }));
  fireEvent.click(screen.getByRole("button", { name: m.studio_note({ index: 1, lane: 4, note: "Hold" }) }));
  fireEvent.click(screen.getByRole("button", { name: m.studio_text() }));
  const editor = screen.getByRole<HTMLTextAreaElement>("textbox", { name: m.studio_source() });
  expect(editor.value).toBe(original.replace(",", "4h[4:1],"));
  fireEvent.click(screen.getByRole("button", { name: m.studio_undo() }));
  expect(editor.value).toBe(original);
  fireEvent.click(screen.getByRole("button", { name: m.studio_redo() }));
  const toggle = () => fireEvent.click(screen.getByRole("button", { name: m.studio_raw() }));
  toggle();
  const master = editor.value;
  expect(master).toContain("&inote_5=(120){8}\n4h[4:1],");
  toggle();
  fireEvent.change(screen.getByRole("combobox", { name: m.studio_add() }), { target: { value: "4" } });
  expect(editor.value).toBe(original);
  toggle();
  expect(editor.value.startsWith(master)).toBe(true);
  expect(editor.value).toContain("&inote_4=(120)");
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: m.studio_difficulty() }).value).toBe("4");
});

test("pad and grid share the selected cell, tool and undo history without moving the source", async () => {
  setup(alreadyPublished, "/me/charts/new?studio=1");
  const source = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: m.studio_source() });
  const original = source.value;
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  press(m.studio_pad());
  press("Break");
  press(m.studio_note({ index: 1, lane: 2, note: "Break" }));
  fireEvent.click(screen.getByRole("checkbox", { name: m.studio_auto_step() }));
  press(m.studio_note({ index: 1, lane: 6, note: "Break" }));
  const pad = screen.getByRole("group", { name: m.studio_pad() });
  fireEvent.keyDown(pad, { key: "7" });
  press(m.studio_grid());
  expect(screen.getByRole("button", { name: "Break" }).getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector(".simai-column[data-active=true]")?.firstElementChild?.textContent).toBe("3");
  press(m.studio_undo());
  press(m.studio_text());
  const restored = screen.getByRole<HTMLTextAreaElement>("textbox", { name: m.studio_source() });
  expect(restored.value).toBe(original.replace(",", "2b/6b,"));
  press(m.studio_redo());
  expect(restored.value).toBe(original.replace(",,", "2b/6b,7b,"));
  press(m.studio_focus());
  expect(document.querySelector(".simai-studio")?.getAttribute("data-focus")).toBe("true");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(document.querySelector(".simai-studio")?.getAttribute("data-focus")).toBe("false");
});

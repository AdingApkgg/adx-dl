import { dehydrate, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { m } from "@/paraglide/messages.js";
import type { LocalChartDraft } from "@/client/author/local-draft";
import ChartNew from "@/client/routes/chart-new";
import { createApiClient } from "@/shared/api-client";
import { makeQueryClient } from "@/shared/query-client";

const storage = vi.hoisted(() => new Map<string, LocalChartDraft>());
const inspect = vi.hoisted(() => vi.fn(async () => ({ title: "Inspected title", artist: "Inspected artist" })));
vi.mock("@/client/author/local-drafts-db", () => ({
  getLocalDraft: async (owner: string, id: string) => storage.get(`${owner}/${id}`),
  saveLocalDraft: async (owner: string, draft: LocalChartDraft) => {
    const saved = { ...draft, revision: draft.revision + 1 };
    storage.set(`${owner}/${draft.id}`, saved);
    return saved;
  },
  removeLocalDraft: async (owner: string, draft: LocalChartDraft) => storage.delete(`${owner}/${draft.id}`),
}));
vi.mock("@/client/lib/local-chart-inspection", () => ({ inspectLocalChart: inspect }));

const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", () => ({ getBrowserApi: () => api, getRenderApi: () => api }));
const Page = ChartNew as unknown as ComponentType<{ loaderData: { actor: string; dehydratedState: ReturnType<typeof dehydrate> } }>;
afterEach(() => { storage.clear(); inspect.mockClear(); vi.unstubAllGlobals(); });

function setup(publish: (input: RequestInit) => Promise<Response> | Response, entry = "/me/charts/new", ownerId = "alice") {
  const me = { id: ownerId, status: "active" };
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "https://community.test").pathname;
    if (path === "/api/v1/me") return Response.json(me);
    if (path === "/api/v1/me/charts/publish" && init) return publish(init);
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
  const body = request.body as FormData;
  const serialized = String(body.get("input"));
  return {
    payload: JSON.parse(serialized) as { draftId: string; title: string; artist: string },
    serialized,
    archive: body.get("archive") as File,
  };
}

test("a saved draft keeps title and file across reload and only confirmed publication sends them", async () => {
  const publish = vi.fn(() => Response.json({ id: "published", publicId: "42", revision: 1 }));
  const first = setup(publish);
  await saveDraft(first.router);
  const entry = first.router.state.location.pathname + first.router.state.location.search;
  expect(first.fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  first.unmount();

  const other = setup(publish, entry, "bob");
  await screen.findByText(m.local_chart_draft_missing());
  other.unmount();

  const reloaded = setup(publish, entry);
  await screen.findByText(/local-chart\.adx/);
  expect((screen.getByRole("textbox", { name: m.chart_title_label() }) as HTMLInputElement).value).toBe("My local chart");
  fireEvent.click(screen.getByRole("button", { name: m.chart_publication() }));
  expect(publish).toHaveBeenCalledTimes(0);
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: m.chart_publication_confirm() }));
  await screen.findByRole("heading", { name: "Author chart" });
  const init = reloaded.fetch.mock.calls.find(([, request]) => request?.method === "POST")?.[1];
  const body = init?.body as FormData;
  expect((body.get("archive") as File).name).toBe("local-chart.adx");
  expect(JSON.parse(String(body.get("input"))).title).toBe("My local chart");
  expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("alice");
  expect(storage.size).toBe(0);
});

test("a single dropped archive can be published without manually saving a draft", async () => {
  let checkpoint: LocalChartDraft | undefined;
  const publish = vi.fn((request: RequestInit) => {
    checkpoint = storage.get(`alice/${publication(request).payload.draftId}`);
    return Response.json({ id: "published", publicId: "42", revision: 1 });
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

  fireEvent.click(within(dialog).getByRole("button", { name: m.chart_publication_confirm() }));
  await screen.findByRole("heading", { name: "Author chart" });
  expect(publish).toHaveBeenCalledTimes(1);
  const request = publication(publish.mock.calls[0]![0]);
  expect(request.payload).toMatchObject({ title: "Inspected title", artist: "Inspected artist" });
  expect(request.archive.name).toBe("dropped-chart.ZIP");
  expect(checkpoint).toMatchObject({ id: request.payload.draftId, submitted: true, revision: 1 });
  expect(view.router.state.location.hash).toBe("#publication");
  expect(storage.size).toBe(0);
});

test("an ambiguous first publish keeps a reloadable draft and replays the original payload", async () => {
  const publish = vi.fn((_: RequestInit) => Response.json({ id: "published", publicId: "42", revision: 1 }));
  publish.mockImplementationOnce(() => { throw new TypeError("Response lost"); });
  const initial = setup(publish);
  await chooseArchive();
  await confirmPublish();
  await screen.findByText(m.local_chart_draft_publish_retry());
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
  expect(retry.archive.name).toBe(first.archive.name);
  expect(await retry.archive.text()).toBe(await first.archive.text());
  expect(storage.size).toBe(0);
});

test("a known first publish rejection returns an editable local draft that can be retried", async () => {
  const publish = vi.fn((_: RequestInit) => Response.json({ id: "published", publicId: "42", revision: 1 }));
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

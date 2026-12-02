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
vi.mock("@/client/author/local-drafts-db", () => ({
  getLocalDraft: async (owner: string, id: string) => storage.get(`${owner}/${id}`),
  saveLocalDraft: async (owner: string, draft: LocalChartDraft) => {
    const saved = { ...draft, revision: draft.revision + 1 };
    storage.set(`${owner}/${draft.id}`, saved);
    return saved;
  },
  removeLocalDraft: async (owner: string, draft: LocalChartDraft) => storage.delete(`${owner}/${draft.id}`),
}));

const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", () => ({ getBrowserApi: () => api, getRenderApi: () => api }));
const Page = ChartNew as unknown as ComponentType<{ loaderData: { actor: string; dehydratedState: ReturnType<typeof dehydrate> } }>;
afterEach(() => { storage.clear(); vi.unstubAllGlobals(); });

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

async function saveDraft(router: ReturnType<typeof createMemoryRouter>) {
  fireEvent.change(await screen.findByLabelText(m.chart_choose_zip()), { target: { files: [new File(["fixture"], "local-chart.adx")] } });
  await screen.findByText(/local-chart\.adx/);
  fireEvent.change(screen.getByRole("textbox", { name: m.chart_title_label() }), { target: { value: "My local chart" } });
  fireEvent.click(screen.getByRole("button", { name: m.local_chart_draft_save() }));
  await waitFor(() => {
    expect(router.state.location.search).toMatch(/^\?draft=/);
    expect(router.state.navigation.state).toBe("idle");
  });
  await screen.findByText(m.local_chart_draft_saved());
}

async function confirmPublish() {
  const button = await waitFor(() => {
    const control = screen.getByRole<HTMLButtonElement>("button", { name: m.chart_publication() });
    expect(control.disabled).toBe(false);
    return control;
  });
  fireEvent.click(button);
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: m.chart_publication_confirm() }));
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

test("an ambiguous publish keeps the original draft payload for an explicit replay", async () => {
  const publish = vi.fn((_: RequestInit) => Response.json({ id: "published", publicId: "42", revision: 1 }));
  publish.mockImplementationOnce(() => { throw new TypeError("Response lost"); });
  const draft = setup(publish);
  await saveDraft(draft.router);
  await confirmPublish();
  await screen.findByText(m.local_chart_draft_publish_retry());
  expect(screen.getByRole("textbox", { name: m.chart_title_label() }).closest("fieldset")?.disabled).toBe(true);
  expect(storage.size).toBe(1);
  expect(publish).toHaveBeenCalledTimes(1);
  await confirmPublish();
  await screen.findByRole("heading", { name: "Author chart" });
  const submitted = publish.mock.calls.map(([request]) => (request.body as FormData).get("input"));
  expect(submitted[1]).toBe(submitted[0]);
});

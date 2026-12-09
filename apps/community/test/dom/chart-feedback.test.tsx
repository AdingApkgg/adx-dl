import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { expect, test, vi } from "vitest";

import { DiscussionComposer } from "@/client/components/discussion-ui";
import ChartFeedbackQueue from "@/client/routes/chart-feedback-queue";
import { m } from "@/paraglide/messages.js";
import { createApiClient } from "@/shared/api-client";
import type { ChartFeedbackItem, DiscussionPage } from "@/shared/discussions";
import { makeQueryClient } from "@/shared/query-client";

const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", () => ({ getRenderApi: () => api, getBrowserApi: () => api }));

test("chart feedback carries category and version-specific anchor; a later comment remains ordinary", async () => {
  const submit = vi.fn(async () => true);
  render(<DiscussionComposer editor="chart" allowChartFeedback anchors={[{ difficulty: 4, durationMs: 60_000, previewSupported: true }]} onSubmit={submit} />);

  const type = screen.getByRole("combobox", { name: m.chart_feedback_type() }) as HTMLSelectElement;
  fireEvent.change(type, { target: { value: "issue" } });
  expect(screen.getByText(m.chart_feedback_public_hint())).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: m.chart_difficulties() }), { target: { value: "4" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: m.discussion_timestamp() }), { target: { value: "2500" } });
  // 使用真实 lazy Markdown 编辑器；整套 DOM 并行冷启动时模块转换可能超过默认的 1 秒，
  // 这里只放宽首次加载等待，不 mock 编辑器，也不放宽后续交互断言。
  const message = await screen.findByRole("textbox", { name: m.discussion_reply() }, { timeout: 4_000 });
  fireEvent.change(message, { target: { value: "**A note is missing here**" } });
  fireEvent.click(screen.getByRole("button", { name: m.discussion_preview() }));
  await screen.findByText("A note is missing here", { selector: "strong" });
  const post = screen.getByRole("button", { name: m.discussion_submit() });
  fireEvent.click(post);
  await waitFor(() => expect(type.value).toBe(""));
  expect(submit).toHaveBeenNthCalledWith(1, "**A note is missing here**", expect.any(String), { difficulty: 4, timestampMs: 2500 }, false, "issue", undefined);
  fireEvent.change(screen.getByRole("textbox", { name: m.discussion_reply() }), { target: { value: "Great work" } });
  await act(async () => { fireEvent.click(post); });
  expect(submit).toHaveBeenNthCalledWith(2, "Great work", expect.any(String), { difficulty: 4 }, false, undefined, undefined);
});

const at = "2026-12-04T06:00:00Z";
const item: ChartFeedbackItem = {
  id: "message-id", chartPublicId: "7", chartTitle: "Practice chart", sourceVersionId: "v1", sourceVersionNumber: 1,
  currentVersionId: "v2", currentVersionNumber: 2, updatedAt: at,
  message: {
    id: "message-id", rootId: null, replyToId: null, body: "A note is missing here", format: "plain", author: null,
    createdAt: at, editedAt: null, revision: 1, state: "visible", difficulty: 4, timestampMs: 2500, locatable: false, publisher: false, quote: null,
  },
  feedback: { kind: "issue", status: "open", revision: 1, fixVersionId: null, fixVersionNumber: null },
};

function QueueRoute() {
  const data = useLoaderData() as { page: DiscussionPage<ChartFeedbackItem>; userId: string };
  return <ChartFeedbackQueue loaderData={data} params={{}} matches={[] as never} />;
}

function HydrateFallback() { return null; }

function view(load: () => ChartFeedbackItem) {
  const client = makeQueryClient();
  client.setQueryData(["me"], { id: "creator", publicId: "3", status: "active" });
  const router = createMemoryRouter([{
    path: "/me/workbench/feedback", Component: QueueRoute, HydrateFallback,
    loader: () => ({ userId: "creator", page: { items: [load()], nextCursor: null } }),
  }], { initialEntries: ["/me/workbench/feedback"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
}

test("the author acknowledges the feedback then links the newer public version", async () => {
  const expected = [
    { expectedRevision: 1, status: "acknowledged" },
    { expectedRevision: 2, status: "fixed", fixVersionId: "v2" },
  ];
  let shown = item;
  const mutate = vi.fn(async (input: unknown, init?: RequestInit) => {
    expect(String(input)).toMatch(/\/api\/v1\/discussions\/feedback\/message-id$/);
    expect(init?.method).toBe("PATCH");
    expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("creator");
    expect(JSON.parse(String(init?.body))).toEqual(expected[shown.feedback.revision - 1]);
    const first = shown.feedback.revision === 1;
    shown = { ...shown, feedback: { ...shown.feedback, status: first ? "acknowledged" : "fixed", revision: first ? 2 : 3,
      fixVersionId: first ? null : "v2", fixVersionNumber: first ? null : 2 } };
    return Response.json(shown);
  });
  vi.stubGlobal("fetch", mutate);
  view(() => shown);

  fireEvent.click(await screen.findByRole("button", { name: m.chart_feedback_acknowledge() }));
  await screen.findByText(m.chart_feedback_acknowledged(), { selector: "span" });
  fireEvent.click(screen.getByRole("button", { name: m.chart_feedback_mark_fixed() }));
  await screen.findByText(m.chart_feedback_fix_version({ version: "2" }));
  expect(mutate).toHaveBeenCalledTimes(2);
});

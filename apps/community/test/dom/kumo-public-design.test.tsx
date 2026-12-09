import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, test } from "vitest";
import Home from "@/client/routes/home";
import PublicLists from "@/client/routes/public-lists";
import PublicListDetail from "@/client/routes/public-list-detail";
import Forum from "@/client/routes/forum";
import ForumTopicRoute from "@/client/routes/forum-topic";
import { DiscussionTopicRow } from "@/client/components/discussion-ui";
import { m } from "@/paraglide/messages.js";
import type { PublicChartsPageDto } from "@/shared/charts";
import type { ForumTopic } from "@/shared/discussions";
import type { LibraryPage, PublicList, PublicListSummary } from "@/shared/library";

const HomePage = Home as unknown as ComponentType<{ loaderData: {
  catalog: Promise<{ discovery: null; publicCharts: PublicChartsPageDto | null; lists: PublicListSummary[] | null }>;
  daily: Promise<null>; featured: Promise<{ items: [] }>; notices: Promise<{ items: [] }>;
} }>;
const ListsPage = PublicLists as unknown as ComponentType<{ loaderData: LibraryPage<PublicListSummary> }>;
function renderPage(element: React.ReactNode, path = "/") {
  const router = createMemoryRouter([{ path: "*", element }], { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}
function home(publicCharts: PublicChartsPageDto | null, lists: PublicListSummary[] | null) {
  return <HomePage loaderData={{ catalog: Promise.resolve({ discovery: null, publicCharts, lists }), daily: Promise.resolve(null), featured: Promise.resolve({ items: [] }), notices: Promise.resolve({ items: [] }) }} />;
}

test("home announces an unavailable chart catalog without presenting a normal empty state", async () => {
  renderPage(home(null, null));
  const status = await screen.findByText(m.public_charts_unavailable());
  expect(status.getAttribute("role")).toBe("status");
  expect(status.closest(".community-empty")).toBeNull();
  expect(screen.queryByText(m.public_charts_empty())).toBeNull();
  expect((await screen.findByText(m.library_unavailable())).getAttribute("role")).toBe("status");
});

test("home distinguishes a successfully loaded empty catalog from an outage", async () => {
  renderPage(home({ items: [], nextCursor: null }, []));
  const status = await screen.findByText(m.public_charts_empty());
  expect(status.getAttribute("role")).toBe("status");
  expect(screen.queryByText(m.public_charts_unavailable())).toBeNull();
  expect(screen.queryByText(m.library_unavailable())).toBeNull();
});


test("filtered forum empty state announces its result and keeps the reset action", async () => {
  renderPage(<Forum loaderData={{ userId: null, page: { boards: Promise.resolve([]), topics: { items: [], pinned: [], nextCursor: null } } }} params={{}} matches={[] as never} />, "/forum?q=quiet&cursor=old");
  const status = await screen.findByRole("status");
  expect(status.textContent).toBe(m.discussion_empty());
  const empty = status.closest(".community-empty");
  expect(empty).not.toBeNull();
  expect(empty?.textContent).toContain(m.ui_forum_empty_hint());
  expect(within(empty as HTMLElement).getByRole("link", { name: m.ui_clear_filters() }).getAttribute("href")).toBe("/forum");
});

function renderTopic(state: ForumTopic["state"], linkedCharts: ForumTopic["linkedCharts"] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["me"], null);
  const topic: ForumTopic = { id: "topic-internal", publicId: "topic-8", boardId: "general", title: state === "visible" ? "A topic" : null, body: state === "visible" ? "A short discussion" : null, format: "markdown", author: null, revision: 1, controlRevision: 1, createdAt: "2026-10-21T00:00:00.000Z", editedAt: null, activityAt: "2026-10-21T00:00:00.000Z", replyCount: 0, locked: false, pin: null, state, subscribed: false, linkedCharts };
  renderPage(<QueryClientProvider client={client}><ForumTopicRoute loaderData={{ userId: null, page: { topic, replies: { items: [], nextCursor: null }, boards: [] } }} params={{ id: topic.publicId }} matches={[] as never} /></QueryClientProvider>, `/forum/${topic.publicId}`);
}

test("nested topic cards keep their heading below the surrounding section", () => {
  const topic = { publicId: "12", title: "Timing notes", state: "visible", pin: null, locked: false, author: null, activityAt: "2026-10-21T00:00:00.000Z", replyCount: 1 } as ForumTopic;
  renderPage(<section><h2>Topics</h2><DiscussionTopicRow topic={topic} headingLevel={3} /></section>, "/forum");
  const heading = screen.getByRole("heading", { level: 3, name: topic.title! });
  expect(within(heading).getByRole("link").getAttribute("href")).toBe("/forum/12");
});

test("removed topic is an unavailable notice, not an ordinary empty result", () => {
  renderTopic("root_removed");
  const notice = screen.getByText(m.discussion_removed_hint());
  expect(notice.getAttribute("role")).toBe("status");
  expect(notice.closest(".community-empty")).toBeNull();
  expect(screen.queryByRole("article", { name: m.ui_forum_reading() })).toBeNull();
});

test("visible topic announces that replies are empty without hiding its body", () => {
  renderTopic("visible");
  expect(screen.getByRole("article", { name: m.ui_forum_reading() }).textContent).toContain("A short discussion");
  expect(screen.getByText(m.ui_forum_reply_empty()).getAttribute("role")).toBe("status");
  expect(screen.queryByText(m.discussion_removed_hint())).toBeNull();
});

test("unavailable linked chart is a notice instead of a dead navigation target", () => {
  renderTopic("visible", [null]);
  const notice = screen.getByText(m.discussion_link_unavailable());
  expect(notice.getAttribute("role")).toBe("status");
  expect(notice.closest("a")).toBeNull();
});

test("unavailable list entry retains its identity in a status notice without a dead chart link", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["me"], null);
  const list: PublicList = { publicId: "8", revision: 1, name: "Evening set", description: "A short collection", publishedAt: "2026-10-21T00:00:00.000Z", author: { publicId: "12", name: "Alice", image: null }, total: 1, entries: [{ publicId: "99", chart: null }], nextCursor: null };
  const DetailPage = PublicListDetail as unknown as ComponentType<{ loaderData: PublicList }>;
  renderPage(<QueryClientProvider client={client}><DetailPage loaderData={list} /></QueryClientProvider>, "/lists/8");
  const notice = screen.getByText(m.ui_library_unavailable_entry()).closest('[role="status"]');
  expect(notice).not.toBeNull();
  expect(notice?.textContent).toContain(m.social_chart_number({ id: "99" }));
  expect(notice?.querySelector("a")).toBeNull();
});

test("public list results nest card headings below the results heading and retain navigation", () => {
  const list: PublicListSummary = { publicId: "8", revision: 1, name: "Evening set", description: "A short collection", publishedAt: "2026-10-21T00:00:00.000Z", author: { publicId: "12", name: "Alice", image: null }, total: 3 };
  renderPage(<ListsPage loaderData={{ items: [list], nextCursor: null }} />, "/lists");
  expect(screen.getByRole("heading", { level: 1, name: m.library_public_title() })).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: m.library_public_title() })).toBeTruthy();
  const heading = screen.getByRole("heading", { level: 3, name: list.name });
  expect(within(heading).getByRole("link", { name: list.name }).getAttribute("href")).toBe("/lists/8");
  expect(screen.getByRole("link", { name: "Alice" }).getAttribute("href")).toBe("/u/12");
});

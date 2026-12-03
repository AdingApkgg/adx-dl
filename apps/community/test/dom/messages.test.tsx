import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { m } from "@/paraglide/messages.js";
import { createApiClient } from "@/shared/api-client";
import type { ChatMessage, ChatThread } from "@/shared/chat";
import { makeQueryClient } from "@/shared/query-client";
import { chatApi, type ChatInbox } from "@/client/queries/chat";
import Messages from "@/client/routes/messages";

const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", () => ({ getRenderApi: () => api, getBrowserApi: () => api }));

const Page = Messages as ComponentType<{ loaderData: { accountId: string; publicId: string | null; inbox: ChatInbox } }>;
const thread: ChatThread = {
  id: "39c1b31a-6f26-4abc-8c00-f9f53d332fe0",
  status: "pending",
  initiatedByMe: false,
  peer: { publicId: "2", name: "Publisher" },
  chartPublicId: "3",
  updatedAt: "2026-12-02T15:00:00Z",
  unread: true,
  requestText: "Can I ask about the chart?",
  lastSequence: 1,
};

function show(inbox: ChatInbox, options: { me?: string; entry?: string } = {}) {
  const client = makeQueryClient();
  client.setQueryData(["me"], { id: options.me ?? "viewer", status: "active" });
  vi.stubGlobal("WebSocket", undefined);
  const router = createMemoryRouter([{
    path: "/me/messages",
    element: <Page loaderData={{ accountId: "viewer", publicId: "1", inbox }} />,
  }], { initialEntries: [options.entry ?? "/me/messages"] });
  return { router, ...render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const requestObservation = {
  countryCode: "JP", region: null, city: null, os: null, browser: "Firefox", observedAt: thread.updatedAt,
};

test("the message page does not render another account's inbox", () => {
  show({ enabled: true, threads: [{ ...thread, requestObservation }] }, { me: "other" });
  expect(screen.queryByText("Publisher")).toBeNull();
  expect(screen.queryByText(m.chat_title())).toBeNull();
  expect(screen.queryByLabelText(m.profile_observation_at_post())).toBeNull();
});

test("pending request details show only information attached when the introduction was sent", () => {
  show({ enabled: true, threads: [{ ...thread, unread: false, requestObservation }] });
  expect(screen.queryByLabelText(m.profile_observation_at_post())).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Publisher/ }));
  const observation = screen.getByLabelText(m.profile_observation_at_post());
  expect(within(observation).getByText(m.user_page_live_location({ location: "日本" }))).toBeTruthy();
  expect(within(observation).getByText(m.user_page_live_browser({ name: "Firefox" }))).toBeTruthy();
  expect(observation.children).toHaveLength(2);
});

test("opening a conversation announces pending history and replaces its placeholder with messages", async () => {
  const accepted: ChatThread = { ...thread, status: "accepted", unread: false };
  let release!: (response: Response) => void;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    if (new URL(String(input)).pathname.endsWith("/messages")) return new Promise<Response>(resolve => { release = resolve; });
    return Response.json({ enabled: true, threads: [accepted] });
  });
  show({ enabled: true, threads: [accepted] });
  fireEvent.click(screen.getByRole("button", { name: /Publisher/ }));
  const history = screen.getByRole("region", { name: m.chat_history() });
  expect(within(history).getByRole("status").textContent).toBe(m.chat_loading());
  expect(history.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
  await waitFor(() => expect(release).toBeTypeOf("function"));
  release(Response.json({
    messages: [{ sequence: 1, authoredByMe: false, text: "Hello", createdAt: accepted.updatedAt, clientId: null, profileObservation: requestObservation }],
    hasMore: false,
  }));
  const message = await within(history).findByText("Hello");
  const article = message.closest("article")!;
  expect(within(article).getByText(m.user_page_live_browser({ name: "Firefox" }))).toBeTruthy();
  expect(article.querySelector("time")?.getAttribute("datetime")).toBe(accepted.updatedAt);
  expect(within(history).queryByRole("status")).toBeNull();
});

test("an incoming request must be accepted before sending a reply and can be reported", async () => {
  let current = thread;
  let messages: ChatMessage[] = [{
    sequence: 1, authoredByMe: false, text: thread.requestText!, createdAt: thread.updatedAt, clientId: null,
  }];
  const calls = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/\/$/, "");
    const auth = new Headers(init?.headers);
    if (path.startsWith("/api/v1/me/chat")) expect(auth.get("X-AstroDX-Actor")).toBe("viewer");
    if (path === "/api/v1/me/chat") return Response.json({ enabled: true, threads: [current] });
    if (path.endsWith("/accept")) {
      expect(init?.body).toBe("{}");
      current = { ...current, status: "accepted" };
      return new Response(null, { status: 204 });
    }
    if (path.endsWith("/read")) {
      current = { ...current, unread: false };
      return new Response(null, { status: 204 });
    }
    if (path.endsWith("/report")) {
      expect(JSON.parse(String(init?.body))).toEqual({ messageSequence: 1, reason: "My reason" });
      return new Response(null, { status: 204 });
    }
    if (path.endsWith("/messages")) {
      if (init?.method === "POST") {
        const { clientId, text } = JSON.parse(String(init.body)) as { clientId: string; text: string };
        expect(clientId).toMatch(/^[a-f0-9-]{36}$/);
        const message = { sequence: 2, authoredByMe: true, text, createdAt: thread.updatedAt, clientId };
        messages = [...messages, message];
        current = { ...current, lastSequence: 2 };
        return Response.json({ message });
      }
      return Response.json({ messages, hasMore: false });
    }
    throw new Error(`Unexpected path ${path}`);
  });
  vi.stubGlobal("fetch", calls);
  const { router } = show({ enabled: true, threads: [thread] });

  fireEvent.click(screen.getByRole("button", { name: /Publisher/ }));
  expect(screen.getByText(thread.requestText!)).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: m.chat_message_label() })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: m.chat_accept() }));
  const composer = await screen.findByRole("textbox", { name: m.chat_message_label() });
  await screen.findByText(thread.requestText!);
  fireEvent.change(composer, { target: { value: "Here is a reply." } });
  fireEvent.click(screen.getByRole("button", { name: m.chat_send() }));
  expect(await screen.findByText("Here is a reply.")).toBeTruthy();
  expect(router.state.location.pathname + router.state.location.search).toBe("/me/messages");

  fireEvent.click(screen.getByRole("button", { name: m.chat_report() }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(thread.requestText!)).toBeTruthy();
  fireEvent.change(within(dialog).getByRole("textbox", { name: m.chat_report_reason() }), { target: { value: "My reason" } });
  fireEvent.click(within(dialog).getByRole("button", { name: m.chat_report_submit() }));
  expect(await screen.findByText(m.chat_report_sent())).toBeTruthy();
  await waitFor(() => expect(calls.mock.calls.some(([input]) => new URL(String(input)).pathname.endsWith("/read"))).toBe(true));
});

test("switching to mutual-only requests keeps the account bound and updates the inbox", async () => {
  let requestPolicy: "all" | "mutual" = "all";
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/\/$/, "");
    if (path === "/api/v1/me/chat") return Response.json({ enabled: true, requestPolicy, threads: [thread] });
    if (path === "/api/v1/me/chat/preferences") {
      expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("viewer");
      expect(JSON.parse(String(init?.body))).toEqual({ requestPolicy: "mutual" });
      requestPolicy = "mutual";
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected path ${path}`);
  });
  vi.stubGlobal("fetch", request);
  show({ enabled: true, requestPolicy, threads: [thread] });

  const control = screen.getByRole("combobox", { name: m.chat_receive_requests() }) as HTMLSelectElement;
  fireEvent.change(control, { target: { value: "mutual" } });
  await waitFor(() => {
    expect(control.value).toBe("mutual");
    expect(request.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/preferences"))).toHaveLength(1);
  });
  expect(screen.getByRole("button", { name: /Publisher/ })).toBeTruthy();
});

test("the SSR inbox API preserves the forwarded login when binding the expected actor", async () => {
  const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("session=ssr");
    expect(headers.get("x-astrodx-actor")).toBe("viewer");
    return Response.json({ enabled: false, threads: [] });
  });
  const ssrApi = createApiClient("https://community.test", { fetch, headers: { cookie: "session=ssr" } });
  await expect(chatApi(ssrApi, "viewer").inbox()).resolves.toEqual({ enabled: false, threads: [] });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("contacting a chart publisher sends one request and opens the pending conversation", async () => {
  const outgoing = { ...thread, initiatedByMe: true, unread: false, requestText: "Question about this chart." };
  let threads: ChatThread[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/v1/users/2") return Response.json({ id: "publisher", publicId: "2", name: "Publisher", status: "active" });
    if (path === "/api/v1/me/chat/requests") {
      expect(JSON.parse(String(init?.body))).toEqual({ recipientPublicId: "2", chartPublicId: "3", text: outgoing.requestText });
      threads = [outgoing];
      return Response.json({ thread: outgoing }, { status: 201 });
    }
    if (path.replace(/\/$/, "") === "/api/v1/me/chat") return Response.json({ enabled: false, threads });
    throw new Error(`Unexpected path ${path}`);
  });
  vi.stubGlobal("fetch", fetch);
  const { router } = show({ enabled: false, threads }, { entry: "/me/messages?contact=2&chart=3" });
  const requestText = await screen.findByRole("textbox", { name: m.chat_request_label() });
  expect(screen.getByRole("link", { name: m.chat_view_chart() }).getAttribute("href")).toBe("/charts/3");
  fireEvent.change(requestText, { target: { value: outgoing.requestText } });
  fireEvent.click(screen.getByRole("button", { name: m.chat_send_request() }));

  expect(await screen.findByText(outgoing.requestText)).toBeTruthy();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(screen.queryByRole("textbox", { name: m.chat_message_label() })).toBeNull();
  expect(fetch.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/requests"))).toHaveLength(1);
});

test("new message finds an eligible user by name and sends a request through the existing consent form", async () => {
  const outgoing = { ...thread, initiatedByMe: true, unread: false, chartPublicId: null, requestText: "Can we talk?" };
  let threads: ChatThread[] = [];
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/\/$/, "");
    if (path === "/api/v1/me/chat") return Response.json({ enabled: true, threads });
    if (path === "/api/v1/me/chat/recipients") {
      expect(url.searchParams.get("q")).toBe("Publisher");
      expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("viewer");
      return Response.json({ recipients: [outgoing.peer] });
    }
    if (path === "/api/v1/users/2") return Response.json({ id: "publisher", publicId: "2", name: "Publisher", status: "active" });
    if (path === "/api/v1/me/chat/requests") {
      expect(JSON.parse(String(init?.body))).toEqual({ recipientPublicId: "2", text: outgoing.requestText });
      threads = [outgoing];
      return Response.json({ thread: outgoing }, { status: 201 });
    }
    throw new Error(`Unexpected path ${path}`);
  });
  vi.stubGlobal("fetch", request);
  const { router } = show({ enabled: true, threads });

  fireEvent.click(screen.getByRole("button", { name: "新建私信" }));
  fireEvent.change(screen.getByRole("searchbox", { name: "搜索用户" }), { target: { value: " Publisher " } });
  fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  fireEvent.click(await screen.findByRole("button", { name: /Publisher/ }));
  await waitFor(() => expect(router.state.location.search).toBe("?contact=2"));
  expect(request.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith("/requests"))).toHaveLength(0);
  const compose = await screen.findByRole("textbox", { name: m.chat_request_label() });
  fireEvent.change(compose, { target: { value: outgoing.requestText } });
  fireEvent.click(screen.getByRole("button", { name: m.chat_send_request() }));

  expect(await screen.findByText(outgoing.requestText)).toBeTruthy();
  expect(screen.getAllByText(m.chat_request_sent()).length).toBeGreaterThan(0);
  expect(screen.queryByRole("textbox", { name: m.chat_message_label() })).toBeNull();
  await waitFor(() => expect(router.state.location.search).toBe(""));
});

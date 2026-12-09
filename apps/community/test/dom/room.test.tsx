import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";

import Room from "@/client/routes/room";
import { m } from "@/paraglide/messages.js";
import { createApiClient } from "@/shared/api-client";
import { makeQueryClient } from "@/shared/query-client";
import type { RoomMessage, RoomMessagesPage } from "@/shared/room";

const api = createApiClient("https://community.test");
const live = vi.hoisted(() => ({ refresh: null as (() => void) | null }));
vi.mock("@/client/lib/browser", () => ({ getRenderApi: () => api, getBrowserApi: () => api }));
vi.mock("@/client/lib/chat-live", () => ({
  useRoomLive: (_accountId: string, refresh: () => void) => { live.refresh = refresh; return true; },
}));
beforeEach(() => { live.refresh = null; });

const peer = { publicId: "2", name: "Sana", image: null };
const owner = { publicId: "1", name: "Ina", image: null };
const posted = "2026-12-04T11:00:00.000Z";
const initial: RoomMessage[] = [{ sequence: 3, sender: peer, authoredByMe: false, text: "<img src=x>", createdAt: posted }];
type LoaderData = { accountId: null; page: null } | { accountId: string; page: RoomMessagesPage };
const Page = Room as ComponentType<{ loaderData: LoaderData }>;

function show({ page = { messages: initial, nextBefore: null }, viewer = "viewer", guest = false, admin = false }: {
  page?: RoomMessagesPage; viewer?: string; guest?: boolean; admin?: boolean;
} = {}) {
  const client = makeQueryClient();
  client.setQueryData(["me"], guest ? null : { id: viewer, status: "active", publicId: "1", isAdmin: admin });
  const router = createMemoryRouter([{
    path: "/room", element: <Page loaderData={guest ? { accountId: null, page: null } : { accountId: "viewer", page }} />,
  }], { initialEntries: ["/room"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return client;
}

test("guest sees the login entry without room content or a live connection", () => {
  show({ guest: true });
  expect(screen.getByRole("heading", { name: m.room_title() })).toBeTruthy();
  expect(screen.getByRole("link", { name: m.nav_sign_in() }).getAttribute("href")).toBe("/login?next=%2Froom");
  expect(screen.queryByText(initial[0].text)).toBeNull();
  expect(live.refresh).toBeNull();
});

test("room escapes text and hides prior history on account changes", async () => {
  const client = show();
  expect(screen.getByText(initial[0].text)).toBeTruthy();
  expect(document.querySelector('img[src="x"]')).toBeNull();
  expect(screen.getByRole("link", { name: peer.name }).getAttribute("href")).toBe("/u/2");
  expect(screen.queryByRole("button", { name: m.room_delete() })).toBeNull();
  await act(async () => { client.setQueryData(["me"], { id: "other", status: "active" }); });
  await waitFor(() => expect(screen.queryByText(initial[0].text)).toBeNull());
});

test("plain text is sent with a stable idempotency key on retry and the live feed refreshes", async () => {
  const writes: { clientId: string; text: string }[] = [];
  const sent: RoomMessage = { ...initial[0], sequence: 4, sender: owner, authoredByMe: true, text: "Hello ✨" };
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(new URL(String(input)).pathname).toBe("/api/v1/room/messages");
    expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("viewer");
    if (init?.method === "POST") {
      writes.push(JSON.parse(String(init.body)));
      if (writes.length === 1) return Response.json({ error: { code: "TEMP", message: "retry" } }, { status: 503 });
      return Response.json({ message: sent }, { status: 201 });
    }
    return Response.json({ messages: [...initial, sent], nextBefore: null });
  });
  vi.stubGlobal("fetch", request);
  show();
  const composer = screen.getByRole("textbox", { name: m.room_message_label() }) as HTMLTextAreaElement;
  fireEvent.change(composer, { target: { value: " Hello ✨ " } });
  fireEvent.click(screen.getByRole("button", { name: m.room_send() }));
  await screen.findByRole("alert");
  expect(composer.value).toBe(" Hello ✨ ");
  fireEvent.click(screen.getByRole("button", { name: m.room_send() }));
  await screen.findByText("Hello ✨");
  expect(writes).toHaveLength(2);
  expect(writes[0].clientId).toMatch(/^[a-f0-9-]{36}$/);
  expect(writes[0].text).toBe("Hello ✨");
  expect(writes[1]).toEqual(writes[0]);
  act(() => { live.refresh?.(); });
  await waitFor(() => expect(request.mock.calls.filter(([, init]) => init?.method === "GET").length).toBeGreaterThan(1));
});

test("the room loads older history and lets an administrator delete through confirmation", async () => {
  const old: RoomMessage = { ...initial[0], sequence: 2, text: "Earlier message" };
  let latest = initial.slice();
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("viewer");
    if (init?.method === "DELETE") {
      expect(url.pathname).toBe("/api/v1/room/messages/3");
      latest = [old];
      return new Response(null, { status: 204 });
    }
    if (url.searchParams.has("before")) {
      expect(url.searchParams.get("before")).toBe("3");
      return Response.json({ messages: [old], nextBefore: null });
    }
    return Response.json({ messages: latest, nextBefore: null });
  });
  vi.stubGlobal("fetch", request);
  show({ page: { messages: latest, nextBefore: 3 }, admin: true });
  fireEvent.click(screen.getByRole("button", { name: m.room_load_older() }));
  await screen.findByText(old.text);

  const article = screen.getByText(initial[0].text).closest("article")!;
  fireEvent.click(within(article).getByRole("button", { name: m.room_delete() }));
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: m.room_delete() }));
  await waitFor(() => expect(screen.queryByText(initial[0].text)).toBeNull());
  expect(screen.getByText(old.text)).toBeTruthy();
});

test("a forbidden refresh hides the old messages and composer", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const pathname = new URL(String(input)).pathname;
    if (pathname === "/api/v1/me") return Response.json({ id: "viewer", status: "active" });
    expect(pathname).toBe("/api/v1/room/messages");
    return Response.json({ error: { code: "FORBIDDEN", message: "forbidden" } }, { status: 403 });
  }));
  show();
  expect(screen.getByText(initial[0].text)).toBeTruthy();
  act(() => { live.refresh?.(); });
  await screen.findByRole("alert");
  expect(screen.queryByText(initial[0].text)).toBeNull();
  expect(screen.queryByRole("textbox", { name: m.room_message_label() })).toBeNull();
});

test("room history displays the selected information attached to the individual send", () => {
  const metadata = { countryCode: "JP", region: null, city: null, browser: "Firefox", os: null, observedAt: "2026-12-04T10:59:00.000Z" };
  show({ page: { messages: [{ ...initial[0], profileObservation: metadata }], nextBefore: null } });
  const article = screen.getByText(initial[0].text).closest("article")!;
  const observation = within(article).getByLabelText(m.profile_observation_at_post());
  expect(within(observation).getByText(m.user_page_live_location({ location: "日本" }))).toBeTruthy();
  expect(within(observation).getByText(m.user_page_live_browser({ name: "Firefox" }))).toBeTruthy();
  expect(observation.children).toHaveLength(2);
  expect(article.querySelector("time")?.getAttribute("datetime")).toBe(posted);
});

test("room search and reaction disclosures stay native and keep their labels", () => {
  show();
  for (const label of [m.room_search(), m.room_react()]) {
    const summary = screen.getByText(label, { selector: "summary" });
    expect(summary.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    summary.focus();
    expect(document.activeElement).toBe(summary);
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    expect(document.activeElement).toBe(summary);
  }
});

test("reply and mention picker send structured targets and can be cancelled without clearing the draft", async () => {
  const writes: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/people")) return Response.json({ people: [peer] });
    if (init?.method === "POST") {
      writes.push(JSON.parse(String(init.body)));
      return Response.json({ message: initial[0] });
    }
    return Response.json({ messages: initial, nextBefore: null });
  }));
  show();
  fireEvent.click(screen.getByRole("button", { name: m.room_reply() }));
  const composer = screen.getByRole("textbox", { name: m.room_message_label() });
  fireEvent.change(composer, { target: { value: "Reply text" } });
  fireEvent.click(screen.getByRole("button", { name: m.room_cancel_reply() }));
  expect((composer as HTMLTextAreaElement).value).toBe("Reply text");
  fireEvent.click(screen.getByRole("button", { name: m.room_reply() }));
  fireEvent.click(within(composer.closest("form")!).getByRole("button", { name: m.room_mention_person() }));
  const input = screen.getByRole("searchbox", { name: m.room_mention_search() });
  fireEvent.change(input, { target: { value: "Sana" } });
  fireEvent.click(await screen.findByRole("button", { name: "Sana · #2" }));
  expect(document.activeElement).toBe(composer);
  const removeName = m.room_remove_mention({ name: peer.name });
  const remove = screen.getByRole("button", { name: removeName });
  expect(remove.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  remove.focus();
  expect(document.activeElement).toBe(remove);
  fireEvent.click(remove);
  expect(screen.queryByRole("button", { name: removeName })).toBeNull();
  expect((composer as HTMLTextAreaElement).value).toBe("Reply text");
  expect(writes).toHaveLength(0);
  fireEvent.click(within(screen.getByRole("article")).getByRole("button", { name: m.room_mention_person() }));
  fireEvent.click(screen.getByRole("button", { name: m.room_send() }));
  await waitFor(() => expect(writes).toEqual([{ clientId: expect.any(String), text: "Reply text", replyTo: 3, mentions: ["2"] }]));
});

import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { expect, test, vi } from "vitest";

import Followers from "@/client/routes/followers";
import { followingApi } from "@/client/queries/following";
import { m } from "@/paraglide/messages.js";
import { createApiClient } from "@/shared/api-client";
import type { FollowersPage } from "@/shared/following";
import { makeQueryClient } from "@/shared/query-client";

const FOLLOWED_AT = "2026-12-04T06:00:00.000Z";
const follower = { id: "edge", follower: { publicId: "7", name: "Sana", image: null }, followedAt: FOLLOWED_AT,
  relationship: { revision: 3, following: false, notify: false, followedAt: null } };
const page: FollowersPage = { items: [follower], nextCursor: "next", totals: { followers: 12, mutual: 4 } };
type LoaderData = { page: FollowersPage; userId: string };

function FollowerRoute() {
  return <Followers loaderData={useLoaderData() as LoaderData} params={{}} matches={[] as never} />;
}

function HydrateFallback() { return null; }

function view(load: () => FollowersPage, initialEntry = "/me/followers") {
  const client = makeQueryClient();
  client.setQueryData(["me"], { id: "viewer", publicId: "1", status: "active" });
  const router = createMemoryRouter([{
    path: "/me/followers", Component: FollowerRoute, HydrateFallback,
    loader: (): LoaderData => ({ userId: "viewer", page: load() }),
  }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return { client, router };
}

test("follower list shows the person, date, full totals and keeps search filters while paging", async () => {
  const { router } = view(() => page, "/me/followers?q=Sa&filter=not_following&cursor=previous");
  const profile = await screen.findByRole("link", { name: /Sana/ });
  expect(profile.getAttribute("href")).toBe("/u/7");
  expect(document.querySelector("time")?.getAttribute("datetime")).toBe(FOLLOWED_AT);
  expect(screen.getByText(m.followers_total({ count: "12" }))).toBeTruthy();
  expect(screen.getByText(m.followers_mutual_total({ count: "4" }))).toBeTruthy();

  const next = new URL(screen.getByRole("link", { name: m.chart_next() }).getAttribute("href")!, "https://community.test");
  expect(Object.fromEntries(next.searchParams)).toEqual({ q: "Sa", filter: "not_following", cursor: "next" });
  const input = screen.getByRole("searchbox", { name: m.followers_search() }) as HTMLInputElement;
  const filter = screen.getByRole("combobox", { name: m.followers_filter() }) as HTMLSelectElement;
  expect(input.value).toBe("Sa");
  expect(filter.value).toBe("not_following");
  fireEvent.change(filter, { target: { value: "mutual" } });
  fireEvent.submit(screen.getByRole("search"));
  await waitFor(() => {
    const params = new URLSearchParams(router.state.location.search);
    expect(Object.fromEntries(params)).toEqual({ q: "Sa", filter: "mutual" });
  });
});

test("follow back sends the original actor and revision, then refreshes into a mutual relationship", async () => {
  let result = page;
  const write = vi.fn(async (_input: unknown, init?: RequestInit) => {
    expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("viewer");
    expect(JSON.parse(String(init?.body))).toEqual({ expectedRevision: 3, following: true, notify: false });
    const relationship = { revision: 4, following: true, notify: false, followedAt: FOLLOWED_AT };
    result = { ...page, items: [{ ...follower, relationship }], totals: { followers: 12, mutual: 5 } };
    return Response.json(relationship);
  });
  vi.stubGlobal("fetch", write);
  view(() => result);

  fireEvent.click(await screen.findByRole("button", { name: m.followers_follow_back() }));
  await screen.findByText(m.followers_mutual_total({ count: "5" }));
  expect(write).toHaveBeenCalledTimes(1);
  expect(String(write.mock.calls[0]?.[0])).toMatch(/\/api\/v1\/me\/following\/authors\/7$/);
  expect(screen.getByText(m.followers_mutual(), { selector: "span" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: m.followers_follow_back() })).toBeNull();
});

test("removing a follower requires confirmation and refreshes the private list", async () => {
  let result = page;
  const write = vi.fn(async (input: unknown, init?: RequestInit) => {
    expect(String(input)).toMatch(/\/api\/v1\/me\/following\/followers\/7$/);
    expect(init?.method).toBe("DELETE");
    expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("viewer");
    result = { items: [], nextCursor: null, totals: { followers: 11, mutual: 4 } };
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", write);
  view(() => result);

  fireEvent.click(await screen.findByRole("button", { name: m.followers_remove() }));
  const modal = await screen.findByRole("alertdialog");
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(within(modal).getByRole("button", { name: m.followers_remove() }));
  await screen.findByText(m.followers_total({ count: "11" }));
  expect(screen.queryByRole("link", { name: /Sana/ })).toBeNull();
  expect(write).toHaveBeenCalledTimes(1);
});

test("follower data disappears when the current account changes", async () => {
  const { client } = view(() => page);
  expect(await screen.findByRole("link", { name: /Sana/ })).toBeTruthy();
  await act(async () => { client.setQueryData(["me"], { id: "other", publicId: "2", status: "active" }); });
  await waitFor(() => expect(screen.queryByRole("link", { name: /Sana/ })).toBeNull());
});

test("follower API sends search, filter and cursor while omitting empty options", async () => {
  const fetch = vi.fn(async (_input: unknown) => Response.json(page));
  const api = followingApi(createApiClient("https://community.test", { fetch }));
  expect(await api.followers({ q: "Sana & friends", filter: "mutual", cursor: "next" })).toEqual(page);
  expect(await api.followers()).toEqual(page);
  const [filtered, unfiltered] = fetch.mock.calls.map(([input]) => new URL(String(input)));
  expect(filtered.pathname).toBe("/api/v1/me/following/followers");
  expect(Object.fromEntries(filtered.searchParams)).toEqual({ q: "Sana & friends", filter: "mutual", cursor: "next" });
  expect(unfiltered.search).toBe("");
});

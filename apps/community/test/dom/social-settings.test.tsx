import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { expect, test, vi } from "vitest";

import SocialSettings from "@/client/routes/social-settings";
import { m } from "@/paraglide/messages.js";
import { createApiClient } from "@/shared/api-client";
import type { BlockedAccountItem, FollowingPage, NotificationPreferences } from "@/shared/following";
import { makeQueryClient } from "@/shared/query-client";

const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", () => ({ getRenderApi: () => api, getBrowserApi: () => api }));

type Page = { blocks: FollowingPage<BlockedAccountItem>; preferences: NotificationPreferences };
function SettingsRoute() {
  const data = useLoaderData() as { userId: string; page: Page };
  return <SocialSettings loaderData={data} params={{}} matches={[] as never} />;
}
function HydrateFallback() { return null; }

test("notification choices persist and a blocked account can be unblocked from the private settings page", async () => {
  const initial: NotificationPreferences = { newFollower: true, reply: true, authorUpdate: true };
  let page: Page = { preferences: initial, blocks: { items: [{ id: "one", account: { publicId: "8", name: "Sana", image: null }, blockedAt: null }], nextCursor: null } };
  const mutate = vi.fn(async (input: unknown, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    expect(init?.method).toBe("PUT");
    expect(new Headers(init?.headers).get("X-AstroDX-Actor")).toBe("viewer");
    const body = JSON.parse(String(init?.body));
    if (pathname.endsWith("/notification-preferences")) {
      expect(body).toEqual({ newFollower: true, reply: false, authorUpdate: true });
      page = { ...page, preferences: body };
      return Response.json(body);
    }
    expect(pathname).toBe("/api/v1/me/following/blocks/8");
    expect(body).toEqual({ blocked: false });
    page = { ...page, blocks: { items: [], nextCursor: null } };
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", mutate);
  const client = makeQueryClient();
  client.setQueryData(["me"], { id: "viewer", publicId: "1", status: "active" });
  const router = createMemoryRouter([{
    path: "/me/following/settings", Component: SettingsRoute, HydrateFallback,
    loader: () => ({ userId: "viewer", page }),
  }], { initialEntries: ["/me/following/settings"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);

  fireEvent.click(await screen.findByRole("checkbox", { name: m.social_settings_replies() }));
  fireEvent.click(screen.getByRole("button", { name: m.site_save() }));
  await screen.findByText(m.social_settings_saved());
  fireEvent.click(screen.getByRole("button", { name: m.social_unblock() }));
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: m.social_unblock() }));
  await screen.findByText(m.social_settings_no_blocks());
  expect(mutate).toHaveBeenCalledTimes(2);
});

import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, test, vi } from "vitest";

import { OnlineIndicator } from "@/client/components/online-indicator";
import { m } from "@/paraglide/messages.js";
import { makeQueryClient } from "@/shared/query-client";

function show() {
  const client = makeQueryClient();
  render(<QueryClientProvider client={client}><MemoryRouter><OnlineIndicator /></MemoryRouter></QueryClientProvider>);
  return client;
}

test("the heartbeat displays an authoritative count linking to the community room", async () => {
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe("/api/v1/presence/heartbeat");
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    expect(init?.cache).toBe("no-store");
    return Response.json({ online: 27 });
  });
  vi.stubGlobal("fetch", request);
  show();

  const link = await screen.findByRole("link", { name: m.presence_online({ count: "27" }) });
  expect(link.getAttribute("href")).toBe("/room");
  expect(request).toHaveBeenCalledTimes(1);
});

test("the last count disappears if a fresh heartbeat cannot read the shared count", async () => {
  const request = vi.fn(async () => Response.json({ online: 3 }));
  vi.stubGlobal("fetch", request);
  const client = show();
  const label = m.presence_online({ count: "3" });
  await screen.findByRole("link", { name: label });

  request.mockResolvedValue(new Response(null, { status: 503 }));
  await act(async () => { await client.invalidateQueries(); });
  await waitFor(() => expect(screen.queryByRole("link", { name: label })).toBeNull());
  expect(screen.queryByRole("link", { name: m.presence_online({ count: "0" }) })).toBeNull();
});

test("a hidden tab starts its heartbeat when it becomes visible", async () => {
  let shown = false;
  const visibility = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => shown ? "visible" : "hidden");
  const request = vi.fn(async () => Response.json({ online: 2 }));
  vi.stubGlobal("fetch", request);
  try {
    show();
    expect(request).not.toHaveBeenCalled();
    await act(async () => {
      shown = true;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await screen.findByRole("link", { name: m.presence_online({ count: "2" }) });
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    visibility.mockRestore();
  }
});

import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useChatLive, useRoomLive } from "@/client/lib/chat-live";

class TestSocket extends EventTarget {
  static sockets: TestSocket[] = [];
  close = vi.fn();

  constructor(readonly url: URL) {
    super();
    TestSocket.sockets.push(this);
  }
}

afterEach(() => {
  TestSocket.sockets = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("refreshes private chat over a page-scoped socket and catches up on reconnect", () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", TestSocket);
  const refresh = vi.fn();
  const { rerender, unmount } = renderHook(({ account }) => useChatLive(account, refresh), {
    initialProps: { account: "alice" },
  });

  const [first] = TestSocket.sockets;
  expect(first.url.pathname).toBe("/api/v1/me/chat/live");
  act(() => { first.dispatchEvent(new Event("open")); });
  act(() => { first.dispatchEvent(new MessageEvent("message", { data: "{invalid json" })); });
  expect(refresh).toHaveBeenCalledTimes(1);
  act(() => { first.dispatchEvent(new MessageEvent("message", { data: '{"type":"changed"}' })); });
  expect(refresh).toHaveBeenCalledTimes(2);
  act(() => { first.dispatchEvent(new CloseEvent("close", { code: 1006 })); });
  act(() => { vi.advanceTimersByTime(2000); });

  const second = TestSocket.sockets[1];
  expect(second).toBeDefined();
  const previousRefreshes = refresh.mock.calls.length;
  act(() => { second.dispatchEvent(new Event("open")); });
  expect(refresh).toHaveBeenCalledTimes(previousRefreshes + 1);

  rerender({ account: "bob" });
  expect(second.close).toHaveBeenCalledTimes(1);
  const current = TestSocket.sockets.at(-1)!;
  expect(current).not.toBe(second);
  const beforeLateEvent = refresh.mock.calls.length;
  act(() => { second.dispatchEvent(new MessageEvent("message", { data: '{"type":"changed"}' })); });
  expect(refresh).toHaveBeenCalledTimes(beforeLateEvent);

  unmount();
  expect(current.close).toHaveBeenCalledTimes(1);
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(TestSocket.sockets).toHaveLength(3);
});

test("abandons a silent socket and reconnects immediately when the network returns", () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", TestSocket);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const refresh = vi.fn();
  const { unmount } = renderHook(() => useChatLive("alice", refresh));
  const [initial] = TestSocket.sockets;

  act(() => {
    initial.dispatchEvent(new Event("open"));
    vi.advanceTimersByTime(25_000);
    initial.dispatchEvent(new MessageEvent("message", { data: '{"type":"heartbeat"}' }));
    vi.advanceTimersByTime(60_000);
  });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(initial.close).not.toHaveBeenCalled();

  act(() => { vi.advanceTimersByTime(9000); });
  expect(initial.close).toHaveBeenCalledTimes(1);
  expect(TestSocket.sockets).toHaveLength(2);

  act(() => {
    window.dispatchEvent(new Event("offline"));
    vi.advanceTimersByTime(60_000);
  });
  expect(TestSocket.sockets).toHaveLength(2);
  act(() => { window.dispatchEvent(new Event("online")); });
  expect(TestSocket.sockets).toHaveLength(3);
  unmount();
  vi.restoreAllMocks();
});

test("the room uses its own live path and treats heartbeats as liveness only", () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", TestSocket);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const refresh = vi.fn();
  const { result, unmount } = renderHook(() => useRoomLive("viewer", refresh));
  const [socket] = TestSocket.sockets;
  expect(socket.url.pathname).toBe("/api/v1/room/live");
  expect(result.current).toBe(false);

  act(() => {
    socket.dispatchEvent(new Event("open"));
    socket.dispatchEvent(new MessageEvent("message", { data: '{"type":"changed"}' }));
    socket.dispatchEvent(new MessageEvent("message", { data: '{"type":"room.heartbeat"}' }));
  });
  expect(result.current).toBe(true);
  expect(refresh).toHaveBeenCalledTimes(1);
  act(() => { socket.dispatchEvent(new MessageEvent("message", { data: '{"type":"room.changed"}' })); });
  expect(refresh).toHaveBeenCalledTimes(2);

  act(() => { socket.dispatchEvent(new CloseEvent("close", { code: 4403 })); });
  expect(result.current).toBe(false);
  expect(refresh).toHaveBeenCalledTimes(3);
  unmount();
});

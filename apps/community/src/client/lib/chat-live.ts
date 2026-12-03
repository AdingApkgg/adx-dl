import { useEffect } from "react";
import { CHAT_HEARTBEAT_MS, CHAT_LIVE_PATH } from "@/shared/chat";

const MAX_RETRY_DELAY_MS = 30_000;
const HTTP_CATCH_UP_MS = 15_000;
const STALE_CONNECTION_MS = CHAT_HEARTBEAT_MS * 2 + HTTP_CATCH_UP_MS;

function liveEvent(data: unknown) {
  if (typeof data !== "string" || data.length > 256) return;
  try {
    const event = JSON.parse(data) as unknown;
    if (event && typeof event === "object" && "type" in event &&
      (event.type === "changed" || event.type === "heartbeat")) return event.type;
  } catch {
    return;
  }
}

export function useChatLive(accountId: string, refresh: () => void): void {
  useEffect(() => {
    let active = true;
    let socket: WebSocket | undefined;
    let connected = false;
    let offline = false;
    let lastSignal = 0;
    let attempt = 0;
    let retry: number | undefined;

    function scheduleReconnect() {
      if (!active || offline || retry !== undefined) return;
      const delay = Math.min(MAX_RETRY_DELAY_MS, 750 * 2 ** Math.min(attempt++, 6));
      retry = window.setTimeout(() => {
        retry = undefined;
        connect();
      }, Math.min(MAX_RETRY_DELAY_MS, delay * (0.75 + Math.random() * 0.5)));
    }

    function connect() {
      if (!active || offline || socket || typeof WebSocket === "undefined") return;
      const endpoint = new URL(CHAT_LIVE_PATH, window.location.href);
      endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
      let current: WebSocket;
      try {
        current = new WebSocket(endpoint);
      } catch {
        scheduleReconnect();
        return;
      }
      socket = current;
      lastSignal = Date.now();
      const isCurrent = () => active && socket === current;
      current.addEventListener("open", () => {
        if (!isCurrent()) return;
        connected = true;
        lastSignal = Date.now();
        attempt = 0;
        refresh();
      });
      current.addEventListener("message", event => {
        if (!isCurrent()) return;
        const type = liveEvent(event.data);
        if (!type) return;
        lastSignal = Date.now();
        if (type === "changed") refresh();
      });
      current.addEventListener("close", event => {
        if (!isCurrent()) return;
        socket = undefined;
        connected = false;
        if (event.code === 4401) catchUp();
        scheduleReconnect();
      });
      current.addEventListener("error", () => {
        if (isCurrent()) current.close();
      });
    }

    function releaseSocket() {
      const current = socket;
      socket = undefined;
      connected = false;
      current?.close();
    }

    function catchUp() {
      if (offline || document.visibilityState === "hidden") return;
      if (socket && Date.now() - lastSignal >= STALE_CONNECTION_MS) {
        releaseSocket();
        scheduleReconnect();
      }
      refresh();
    }

    function wentOffline() {
      offline = true;
      releaseSocket();
    }

    function cameOnline() {
      offline = false;
      if (retry !== undefined) window.clearTimeout(retry);
      retry = undefined;
      connect();
      catchUp();
    }

    window.addEventListener("focus", catchUp);
    window.addEventListener("online", cameOnline);
    window.addEventListener("offline", wentOffline);
    document.addEventListener("visibilitychange", catchUp);
    const fallback = window.setInterval(() => {
      if (!connected || Date.now() - lastSignal >= STALE_CONNECTION_MS) catchUp();
    }, HTTP_CATCH_UP_MS);
    connect();

    return () => {
      active = false;
      releaseSocket();
      window.clearInterval(fallback);
      if (retry !== undefined) window.clearTimeout(retry);
      window.removeEventListener("focus", catchUp);
      window.removeEventListener("online", cameOnline);
      window.removeEventListener("offline", wentOffline);
      document.removeEventListener("visibilitychange", catchUp);
    };
  }, [accountId, refresh]);
}

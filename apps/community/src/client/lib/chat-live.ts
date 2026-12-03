import { useEffect } from "react";
import { CHAT_LIVE_PATH } from "@/shared/chat";

const MAX_RETRY_DELAY_MS = 30_000;
const HTTP_CATCH_UP_MS = 15_000;

function changed(data: unknown): boolean {
  if (typeof data !== "string" || data.length > 256) return false;
  try {
    const event = JSON.parse(data) as unknown;
    return !!event && typeof event === "object" && "type" in event && event.type === "changed";
  } catch {
    return false;
  }
}

export function useChatLive(accountId: string, refresh: () => void): void {
  useEffect(() => {
    let active = true;
    let socket: WebSocket | undefined;
    let connected = false;
    let attempt = 0;
    let retry: number | undefined;

    function scheduleReconnect() {
      if (!active || retry !== undefined) return;
      const delay = Math.min(MAX_RETRY_DELAY_MS, 750 * 2 ** Math.min(attempt++, 6));
      retry = window.setTimeout(() => {
        retry = undefined;
        connect();
      }, Math.min(MAX_RETRY_DELAY_MS, delay * (0.75 + Math.random() * 0.5)));
    }

    function connect() {
      if (!active || socket || typeof WebSocket === "undefined") return;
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
      const isCurrent = () => active && socket === current;
      current.addEventListener("open", () => {
        if (!isCurrent()) return;
        connected = true;
        attempt = 0;
        refresh();
      });
      current.addEventListener("message", event => {
        if (isCurrent() && changed(event.data)) refresh();
      });
      current.addEventListener("close", () => {
        if (!isCurrent()) return;
        socket = undefined;
        connected = false;
        scheduleReconnect();
      });
      current.addEventListener("error", () => {
        if (isCurrent()) current.close();
      });
    }

    function catchUp() {
      if (document.visibilityState !== "hidden") refresh();
    }

    window.addEventListener("focus", catchUp);
    window.addEventListener("online", catchUp);
    document.addEventListener("visibilitychange", catchUp);
    const fallback = window.setInterval(() => {
      if (!connected) catchUp();
    }, HTTP_CATCH_UP_MS);
    connect();

    return () => {
      active = false;
      socket?.close();
      window.clearInterval(fallback);
      if (retry !== undefined) window.clearTimeout(retry);
      window.removeEventListener("focus", catchUp);
      window.removeEventListener("online", catchUp);
      document.removeEventListener("visibilitychange", catchUp);
    };
  }, [accountId, refresh]);
}

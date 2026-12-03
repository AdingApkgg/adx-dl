import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { Link } from "react-router";

import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { okJson } from "@/shared/api-client";
import { PRESENCE_HEARTBEAT_INTERVAL_MS, PRESENCE_HEARTBEAT_PATH } from "@/shared/presence";

function subscribeToVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function isVisible() {
  return document.visibilityState !== "hidden";
}

async function heartbeat(signal: AbortSignal) {
  const payload: { online?: unknown } | null = await okJson(await fetch(PRESENCE_HEARTBEAT_PATH, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    signal,
  }));
  const online = payload?.online;
  if (typeof online !== "number" || !Number.isSafeInteger(online) || online < 0) {
    throw new Error("Invalid community presence count");
  }
  return online;
}

function refreshOnline(signal: AbortSignal) {
  // A new visitor can open two windows before the first response sets the signed cookie.
  const locks = navigator.locks;
  return locks ? locks.request("adxc-presence-heartbeat", { signal }, () => heartbeat(signal)) : heartbeat(signal);
}

export function OnlineIndicator({ accountId }: { accountId?: string } = {}) {
  const visible = useSyncExternalStore(subscribeToVisibility, isVisible, () => false);
  const count = useQuery({
    queryKey: ["community", "online", accountId ?? null],
    queryFn: ({ signal }) => refreshOnline(signal),
    enabled: visible,
    staleTime: PRESENCE_HEARTBEAT_INTERVAL_MS,
    gcTime: 0,
    retry: false,
    networkMode: "always",
    refetchInterval: PRESENCE_HEARTBEAT_INTERVAL_MS,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  if (!visible || !count.isSuccess) return null;

  const locale = getLocale();
  const label = m.presence_online({ count: new Intl.NumberFormat(locale).format(count.data) });
  const compact = m.presence_online({ count: new Intl.NumberFormat(locale, { notation: "compact" }).format(count.data) });
  return <Link to={localizeHref("/room")} className="community-online-indicator" aria-label={label} title={label}>
    <span className="community-online-dot" aria-hidden="true" />
    <span className="community-online-label" aria-hidden="true">{label}</span>
    <span className="community-online-compact" aria-hidden="true">{compact}</span>
  </Link>;
}

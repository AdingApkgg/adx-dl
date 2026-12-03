import { useEffect, useState, useSyncExternalStore } from "react";

import {
  DEFAULT_LIVE_PROFILE_SETTINGS,
  hasVisibleLiveProfile,
  LIVE_PROFILE_TTL_SECONDS,
  type LiveProfileInfo,
  type LiveProfileSettings,
} from "@/shared/live-profile";
import { PRESENCE_HEARTBEAT_INTERVAL_MS } from "@/shared/presence";

const LIVE_PROFILE_READ_INTERVAL_MS = 10_000;
const REQUEST_TIMEOUT_MS = 8_000;
const GPS_TTL_MS = LIVE_PROFILE_TTL_SECONDS * 1000;

function subscribeVisibility(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

const visible = () => document.visibilityState === "visible";
const serverHidden = () => false;

export function useLiveProfileForeground() {
  return useSyncExternalStore(subscribeVisibility, visible, serverHidden);
}

let locationActor: string | null = null;
let gpsOffer: { actorId: string; countryCode: string; expiresAt: number } | undefined;
let gpsExpiry: ReturnType<typeof setTimeout> | undefined;
const gpsListeners = new Set<(actorId: string) => void>();

function clearOffer() {
  clearTimeout(gpsExpiry);
  gpsExpiry = undefined;
  gpsOffer = undefined;
}

function notifyGpsChange(actorId: string) {
  for (const listener of gpsListeners) listener(actorId);
}

/** An explicit GPS result is usable only in the active account's current page session. */
export function offerGpsCountry(countryCode: string, actorId: string) {
  if (actorId !== locationActor || !/^[A-Z]{2}$/u.test(countryCode)) return;
  clearOffer();
  gpsOffer = { actorId, countryCode, expiresAt: Date.now() + GPS_TTL_MS };
  gpsExpiry = setTimeout(() => {
    clearOffer();
    notifyGpsChange(actorId);
  }, GPS_TTL_MS);
  notifyGpsChange(actorId);
}

function currentGpsCountry(actorId: string) {
  return gpsOffer?.actorId === actorId && gpsOffer.expiresAt > Date.now() ? gpsOffer.countryCode : undefined;
}

export function LiveProfilePublisher({ actorId, settings }: { actorId: string | null; settings?: LiveProfileSettings }) {
  const foreground = useLiveProfileForeground();
  const { country, os, browser, precision } = settings ?? DEFAULT_LIVE_PROFILE_SETTINGS;
  const enabled = hasVisibleLiveProfile({ country, os, browser, precision });

  useEffect(() => {
    locationActor = country ? actorId : null;
    clearOffer();
    return () => {
      locationActor = null;
      clearOffer();
    };
  }, [actorId, country]);

  useEffect(() => {
    if (!actorId || !enabled || !foreground) return;
    const accountId = actorId;
    let stopped = false;
    let request: AbortController | undefined;
    let queued = false;

    async function publish() {
      if (stopped || !visible()) return;
      if (request) {
        queued = true;
        return;
      }
      const pending = new AbortController();
      request = pending;
      const timeout = setTimeout(() => pending.abort(), REQUEST_TIMEOUT_MS);
      const gpsCountryCode = country ? currentGpsCountry(accountId) : undefined;
      try {
        await fetch("/api/v1/me/profile/live", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-AstroDX-Actor": accountId },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({ gpsCountryCode }),
          signal: pending.signal,
        });
      } catch {
        // The next foreground heartbeat can recover a transient connection failure.
      } finally {
        clearTimeout(timeout);
        request = undefined;
        if (queued) {
          queued = false;
          void publish();
        }
      }
    }

    const refresh = () => { void publish(); };
    const gpsChanged = (changedActor: string) => {
      if (country && changedActor === accountId) refresh();
    };
    const interval = setInterval(refresh, PRESENCE_HEARTBEAT_INTERVAL_MS);
    gpsListeners.add(gpsChanged);
    window.addEventListener("online", refresh);
    refresh();
    return () => {
      stopped = true;
      request?.abort();
      clearInterval(interval);
      gpsListeners.delete(gpsChanged);
      window.removeEventListener("online", refresh);
    };
  }, [actorId, browser, country, enabled, foreground, os, precision]);

  return null;
}

/** The caller mounts this view only in the foreground. Snapshots never enter the shared query cache. */
export function usePublicLiveProfile(publicId: string) {
  const [snapshot, setSnapshot] = useState<{ live: LiveProfileInfo; expiresAt: number } | null>(null);

  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;
    let readTimeout: ReturnType<typeof setTimeout> | undefined;
    let snapshotExpiry: ReturnType<typeof setTimeout> | undefined;

    function hide() {
      clearTimeout(snapshotExpiry);
      if (active) setSnapshot(null);
    }

    async function refresh() {
      if (request || !visible()) return;
      const pending = new AbortController();
      request = pending;
      const startedAt = Date.now();
      const startedTick = performance.now();
      readTimeout = setTimeout(() => {
        pending.abort();
        hide();
      }, REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(`/api/v1/users/${encodeURIComponent(publicId)}/live`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: pending.signal,
        });
        if (!response.ok) throw new Error("Live profile unavailable");
        const { live, freshForMs } = await response.json() as { live: LiveProfileInfo | null; freshForMs: number };
        if (!active || pending.signal.aborted) return;
        // The Redis TTL is measured in the server's response. Subtract the full trip conservatively.
        const elapsed = Math.max(Date.now() - startedAt, performance.now() - startedTick);
        const remaining = Math.min(freshForMs, LIVE_PROFILE_TTL_SECONDS * 1000) - elapsed;
        if (!live || !Number.isFinite(remaining) || remaining <= 0) {
          hide();
          return;
        }
        clearTimeout(snapshotExpiry);
        setSnapshot({ live, expiresAt: Date.now() + remaining });
        snapshotExpiry = setTimeout(hide, remaining);
      } catch {
        hide();
      } finally {
        clearTimeout(readTimeout);
        request = undefined;
      }
    }

    const interval = setInterval(() => { void refresh(); }, LIVE_PROFILE_READ_INTERVAL_MS);
    void refresh();
    return () => {
      active = false;
      request?.abort();
      clearInterval(interval);
      clearTimeout(readTimeout);
      clearTimeout(snapshotExpiry);
    };
  }, [publicId]);

  return snapshot && snapshot.expiresAt > Date.now() ? snapshot.live : null;
}

import { useEffect, useState } from "react";

import {
  DEFAULT_LIVE_PROFILE_SETTINGS,
  hasVisibleLiveProfile,
  type LiveProfileSettings,
  type ProfileObservation,
} from "@/shared/live-profile";

const observationListeners = new Set<(actorId: string) => void>();
let visitedActor: string | null = null;

/** Refresh the account's shared observation for a site visit or an explicit preview. */
export async function refreshProfileObservation(actorId: string, gpsCountryCode?: string, signal?: AbortSignal) {
  if (signal?.aborted) return;
  try {
    const response = await fetch("/api/v1/me/profile/observation", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-AstroDX-Actor": actorId },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ gpsCountryCode }),
      signal,
    });
    if (response.ok && !signal?.aborted) {
      for (const listener of observationListeners) listener(actorId);
    }
  } catch {
    // A failed capture leaves the last successful observation intact.
  }
}

export function ProfileObservationCapture({ actorId, settings }: {
  actorId: string | null | undefined;
  settings?: LiveProfileSettings;
}) {
  const enabled = hasVisibleLiveProfile(settings ?? DEFAULT_LIVE_PROFILE_SETTINGS);

  useEffect(() => {
    const controller = new AbortController();
    // StrictMode cleans up the trial effect before this microtask can send a request.
    queueMicrotask(() => {
      if (controller.signal.aborted || actorId === undefined) return;
      if (!actorId) {
        visitedActor = null;
        return;
      }
      // Count each authenticated visit once, including a visit with sharing disabled.
      if (visitedActor === actorId) return;
      visitedActor = actorId;
      if (enabled) void refreshProfileObservation(actorId, undefined, controller.signal);
    });
    return () => controller.abort();
  }, [actorId, enabled]);

  return null;
}

/** Keep this page's observation out of the shared query cache. */
export function useProfileObservation(publicId: string, ownerActorId: string | null) {
  const [observation, setObservation] = useState<ProfileObservation | null>(null);

  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;

    async function read() {
      if (!active) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch("/api/v1/users/" + encodeURIComponent(publicId) + "/observation", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Profile observation unavailable");
        const result = await response.json() as { observation: ProfileObservation | null };
        if (!controller.signal.aborted) setObservation(result.observation ?? null);
      } catch {
        if (!controller.signal.aborted) setObservation(null);
      }
    }

    function onCapture(actorId: string) {
      if (actorId === ownerActorId) void read();
    }
    if (ownerActorId) observationListeners.add(onCapture);
    queueMicrotask(() => { void read(); });
    return () => {
      active = false;
      request?.abort();
      observationListeners.delete(onCapture);
    };
  }, [publicId, ownerActorId]);

  return observation;
}

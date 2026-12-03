import { okJson } from "@/shared/api-client";
import type { LiveLocation } from "@/shared/live-profile";
import { getBrowserApi } from "./browser";
import { lookupGpsRegionCode } from "./gps-region";

export type ProfileLocationMethod = "gps" | "ip";

export class LocationPermissionDenied extends Error {}

function readPosition(signal: AbortSignal): Promise<GeolocationPosition> {
  signal.throwIfAborted();
  const geolocation = navigator.geolocation;
  if (!geolocation) return Promise.reject(new Error("Geolocation unavailable"));

  return new Promise<GeolocationPosition>((resolve, reject) => {
    function abort() {
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
    try {
      geolocation.getCurrentPosition(
        position => {
          signal.removeEventListener("abort", abort);
          resolve(position);
        },
        failure => {
          signal.removeEventListener("abort", abort);
          reject(failure.code === 1 ? new LocationPermissionDenied() : failure);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 },
      );
    } catch (failure) {
      signal.removeEventListener("abort", abort);
      reject(failure);
    }
  });
}

export async function previewProfileLocation(method: ProfileLocationMethod, signal: AbortSignal): Promise<LiveLocation> {
  if (method === "ip") {
    return okJson(await getBrowserApi().api.v1.me.profile.location.ip.$post(
      { json: {} }, { init: { signal, cache: "no-store", credentials: "same-origin" } },
    ));
  }

  const { coords } = await readPosition(signal);
  signal.throwIfAborted();
  const countryCode = await lookupGpsRegionCode(coords.latitude, coords.longitude, signal);
  return { countryCode, region: null, city: null };
}

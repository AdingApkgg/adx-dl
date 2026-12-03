import { getLocale } from "@/paraglide/runtime.js";
import { okJson } from "@/shared/api-client";
import { getBrowserApi } from "./browser";
import { lookupGpsRegion } from "./gps-region";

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

export async function suggestProfileLocation(method: ProfileLocationMethod, signal: AbortSignal): Promise<string | null> {
  const locale = getLocale();
  if (method === "ip") {
    const result = await okJson(await getBrowserApi().api.v1.me.profile.location.ip.$post(
      { json: {} }, { init: { signal, cache: "no-store", credentials: "same-origin" } },
    ));
    if (!result.countryCode) return null;
    return new Intl.DisplayNames(locale, { type: "region", fallback: "none" }).of(result.countryCode) ?? null;
  }

  const { coords } = await readPosition(signal);
  signal.throwIfAborted();
  return lookupGpsRegion(coords.latitude, coords.longitude, locale, signal);
}

import { z } from "zod";
import {
  EMPTY_LIVE_LOCATION, type LiveLocation, type LiveProfileInfo,
  type LiveProfileSettings, limitLiveLocation,
} from "@/shared/live-profile";
import { parseDeviceNames } from "@/shared/device-names";

const regionDisplay = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const countrySchema = z.string().refine(code => /^[A-Z]{2}$/u.test(code) && code !== "ZZ" && code !== "XX" && regionDisplay.of(code) !== undefined);
export const profileObservationInput = z.strictObject({ gpsCountryCode: countrySchema.optional() });

export function publicLiveProfile(value: LiveProfileInfo, settings: LiveProfileSettings): LiveProfileInfo | null {
  const filtered = {
    ...(settings.country ? limitLiveLocation(value, settings.precision) : EMPTY_LIVE_LOCATION),
    os: settings.os ? value.os : null,
    browser: settings.browser ? value.browser : null,
  };
  return Object.values(filtered).some(part => part !== null) ? filtered : null;
}

export function makeLiveProfile(location: LiveLocation, userAgent: string | undefined, settings: LiveProfileSettings) {
  const device = settings.os || settings.browser ? parseDeviceNames(userAgent, { knownBrowserOnly: true }) : { os: null, browser: null };
  return publicLiveProfile({ ...location, ...device }, settings);
}

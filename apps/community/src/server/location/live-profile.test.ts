import { expect, test } from "bun:test";

import {
  DEFAULT_LIVE_PROFILE_SETTINGS, EMPTY_LIVE_LOCATION,
} from "@/shared/live-profile";
import { profileObservationInput, makeLiveProfile, publicLiveProfile } from "./live-profile";

const city = { countryCode: "CN", region: "广东省", city: "深圳市" };
const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36";

test("builds only the opted-in device families and caps detail by precision", () => {
  expect(makeLiveProfile(city, chrome, DEFAULT_LIVE_PROFILE_SETTINGS)).toBeNull();
  expect(makeLiveProfile(city, chrome, { country: true, os: true, browser: false, precision: "region" })).toEqual({
    countryCode: "CN", region: "广东省", city: null, os: "Windows", browser: null,
  });
  expect(makeLiveProfile(city, "DeviceSentinel/123 (Windows NT 10.0)", {
    country: false, os: true, browser: true, precision: "city",
  })).toEqual({ ...EMPTY_LIVE_LOCATION, os: "Windows", browser: null });
  expect(publicLiveProfile({ ...city, os: "Windows", browser: "Chrome" }, {
    country: true, os: false, browser: true, precision: "country",
  })).toEqual({ countryCode: "CN", region: null, city: null, os: null, browser: "Chrome" });
});

test("accepts a validated GPS country while rejecting raw coordinates and other fields", () => {
  expect(profileObservationInput.safeParse({ gpsCountryCode: "JP" }).success).toBe(true);
  for (const gpsCountryCode of ["ZZ", "xx", "AA", "日本", "US-OR"]) {
    expect(profileObservationInput.safeParse({ gpsCountryCode }).success).toBe(false);
  }
  expect(profileObservationInput.safeParse({ gpsCountryCode: "JP", latitude: 0, longitude: 0 }).success).toBe(false);
});

import { expect, test } from "bun:test";
import {
  DEFAULT_LIVE_PROFILE_SETTINGS,
  EMPTY_LIVE_LOCATION,
  formatLiveLocation,
  hasVisibleLiveProfile,
  limitLiveLocation,
} from "./live-profile";

const chicago = { countryCode: "US", region: "Illinois", city: "Chicago" };

test("location precision is a maximum and never fabricates narrower levels", () => {
  expect(hasVisibleLiveProfile(DEFAULT_LIVE_PROFILE_SETTINGS)).toBe(false);
  expect(hasVisibleLiveProfile({ ...DEFAULT_LIVE_PROFILE_SETTINGS, os: true })).toBe(true);
  expect(limitLiveLocation(chicago, "country")).toEqual({ countryCode: "US", region: null, city: null });
  expect(limitLiveLocation(chicago, "region")).toEqual({ countryCode: "US", region: "Illinois", city: null });
  expect(limitLiveLocation(chicago, "city")).toEqual(chicago);
  expect(limitLiveLocation({ countryCode: "JP", region: null, city: null }, "city"))
    .toEqual({ countryCode: "JP", region: null, city: null });
  expect(limitLiveLocation({ countryCode: null, region: "Illinois", city: "Chicago" }, "city"))
    .toEqual(EMPTY_LIVE_LOCATION);
});

test("formats only available subdivision names with a localized country", () => {
  expect(formatLiveLocation(EMPTY_LIVE_LOCATION, "en")).toBeNull();
  expect(formatLiveLocation(chicago, "en")).toBe("Chicago, Illinois, United States");
  expect(formatLiveLocation({ countryCode: "JP", region: null, city: null }, "ja")).toBe("日本");
  const chinaName = new Intl.DisplayNames("zh", { type: "region" }).of("CN");
  expect(formatLiveLocation({ countryCode: "CN", region: "上海", city: "上海" }, "zh")).toBe(`${chinaName} · 上海`);
});

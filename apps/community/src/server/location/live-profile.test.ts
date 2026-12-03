import { expect, test } from "bun:test";

import {
  DEFAULT_LIVE_PROFILE_SETTINGS, EMPTY_LIVE_LOCATION, LIVE_PROFILE_TTL_SECONDS, type LiveProfileInfo,
} from "@/shared/live-profile";
import { createRedisLiveProfile, liveProfilePublishInput, makeLiveProfile, publicLiveProfile } from "./live-profile";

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
  expect(liveProfilePublishInput.safeParse({ gpsCountryCode: "JP" }).success).toBe(true);
  for (const gpsCountryCode of ["ZZ", "xx", "AA", "日本", "US-OR"]) {
    expect(liveProfilePublishInput.safeParse({ gpsCountryCode }).success).toBe(false);
  }
  expect(liveProfilePublishInput.safeParse({ gpsCountryCode: "JP", latitude: 0, longitude: 0 }).success).toBe(false);
});

test("uses version-scoped Redis records with a 60-second TTL and hides expired, malformed, or unavailable data", async () => {
  const snapshot: LiveProfileInfo = { ...city, os: null, browser: null };
  const commands: [string, string[]][] = [];
  let expires = 0;
  let now = 0;
  let value: string | undefined;
  let key: string | undefined;
  const redis = {
    async send(command: string, args: string[]) {
      commands.push([command, args]);
      if (command === "SET") {
        [key, value] = args;
        expires = now + Number(args[3]) * 1000;
      }
      if (command === "EVAL") return key === args[2] && now < expires ? [value, expires - now] : [];
      return null;
    },
  };
  const service = createRedisLiveProfile({ redis, secret: "private-fixture-key" });
  await service.store("private-fixture-id", 2, snapshot);
  const [first] = commands;
  expect(first?.[0]).toBe("SET");
  expect(first?.[1].slice(2)).toEqual(["EX", String(LIVE_PROFILE_TTL_SECONDS)]);
  expect(first?.[1][0]).not.toContain("private-fixture-id");
  expect(JSON.parse(first?.[1][1] ?? "")).toEqual(snapshot);
  expect(await service.read("private-fixture-id", 2)).toEqual({ value: snapshot, freshForMs: 60_000 });
  now += 1_234;
  expect(await service.read("private-fixture-id", 2)).toEqual({ value: snapshot, freshForMs: 58_766 });
  expect(await service.read("private-fixture-id", 3)).toBeNull();

  now += 60_000;
  expect(await service.read("private-fixture-id", 2)).toBeNull();
  now = 0;
  value = '{"unexpected":true}';
  expect(await service.read("private-fixture-id", 2)).toBeNull();
  const unavailable = createRedisLiveProfile({ redis: { send: async () => { throw Error("connection unavailable"); } }, secret: "test" });
  await unavailable.store("private-fixture-id", 2, snapshot);
  expect(await unavailable.read("private-fixture-id", 2)).toBeNull();
});

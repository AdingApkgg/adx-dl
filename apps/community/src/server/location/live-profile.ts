import { createHmac } from "node:crypto";
import { z } from "zod";
import { COUNTRY_REGION_MAX } from "@/shared/country-region";
import {
  EMPTY_LIVE_LOCATION, LIVE_PROFILE_TTL_SECONDS, type LiveLocation, type LiveProfileInfo,
  type LiveProfileSettings, limitLiveLocation,
} from "@/shared/live-profile";
import { parseDeviceNames } from "@/shared/device-names";
import type { RedisCommandSender } from "../middleware/rate-limit";
import { withTimeout } from "../with-timeout";

const rescanTimeout = 1000;
const READ_CURRENT = `
local value = redis.call('GET', KEYS[1])
if not value then return {} end
local ttl = redis.call('PTTL', KEYS[1])
if ttl <= 0 then return {} end
return {value, ttl}
`;
const regionDisplay = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const countrySchema = z.string().refine(code => /^[A-Z]{2}$/u.test(code) && code !== "ZZ" && code !== "XX" && regionDisplay.of(code) !== undefined);
const displayText = z.string().max(COUNTRY_REGION_MAX).nullable();
const liveSchema = z.strictObject({
  countryCode: countrySchema.nullable(),
  region: displayText,
  city: displayText,
  os: displayText,
  browser: displayText,
});
export const liveProfilePublishInput = z.strictObject({ gpsCountryCode: countrySchema.optional() });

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

export function createRedisLiveProfile(input: { redis: RedisCommandSender; secret: string }) {
  // Versioned policy keys cannot expose an in-flight write made against an old consent setting.
  const key = (id: string, revision: number) =>
    `adxc:live-profile:v1:${createHmac("sha256", input.secret).update(`${id}:${revision}`).digest("hex")}`;
  return {
    async store(id: string, revision: number, value: LiveProfileInfo | null): Promise<void> {
      try {
        if (!value) {
          await withTimeout(input.redis.send("DEL", [key(id, revision)]), rescanTimeout);
        } else {
          await withTimeout(input.redis.send("SET", [
            key(id, revision), JSON.stringify(value), "EX", String(LIVE_PROFILE_TTL_SECONDS),
          ]), rescanTimeout);
        }
      } catch {
        // Redis is optional for live display. No durable or in-process fallback retains this information.
      }
    },
    async read(id: string, revision: number): Promise<{ value: LiveProfileInfo; freshForMs: number } | null> {
      try {
        const stored = await withTimeout(input.redis.send("EVAL", [READ_CURRENT, "1", key(id, revision)]), rescanTimeout);
        if (!Array.isArray(stored)) return null;
        const [saved, ttl] = stored;
        if (typeof saved !== "string" || typeof ttl !== "number" || !Number.isInteger(ttl) ||
          ttl <= 0 || ttl > LIVE_PROFILE_TTL_SECONDS * 1000) return null;
        const parsed = liveSchema.safeParse(JSON.parse(saved));
        return parsed.success ? { value: parsed.data, freshForMs: ttl } : null;
      } catch {
        return null;
      }
    },
  };
}

export type LiveProfileService = ReturnType<typeof createRedisLiveProfile>;

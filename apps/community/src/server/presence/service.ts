import { createHash, createHmac } from "node:crypto";
import type { RedisCommandSender } from "../middleware/rate-limit";
import { withTimeout } from "../with-timeout";

const activeWindowMs = 60_000;
const bucketTtlMs = 75_000;
const maxMembers = 50_000;

// Use Redis time so different web instances agree on expiry, and keep admission, count and expiry atomic.
const HEARTBEAT = `
local now = redis.call('TIME')
local ms = tonumber(now[1]) * 1000 + math.floor(tonumber(now[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ms - tonumber(ARGV[3]))
if ARGV[2] ~= '' then redis.call('ZREM', KEYS[1], ARGV[2]) end
local current = redis.call('ZCARD', KEYS[1])
if current < tonumber(ARGV[5]) or redis.call('ZSCORE', KEYS[1], ARGV[1]) then
  redis.call('ZADD', KEYS[1], ms, ARGV[1])
end
redis.call('PEXPIRE', KEYS[1], ARGV[4])
local online = redis.call('ZCARD', KEYS[1])
if online >= tonumber(ARGV[5]) then return -1 end
return online
`;

function derive(secret: string, purpose: string) {
  return createHmac("sha256", secret).update(purpose).digest("hex");
}

export function createRedisPresence(input: {
  redis: RedisCommandSender;
  origin: string;
  secret: string;
  key?: string;
}) {
  const url = new URL(input.origin);
  const origin = url.origin;
  const secure = url.protocol === "https:";
  const cookieSecret = derive(input.secret, "adxc-presence-cookie-v1");
  const identitySecret = derive(input.secret, "adxc-presence-member-v1");
  const key = input.key ?? `adxc:presence:v1:${createHash("sha256").update(origin).digest("hex").slice(0, 24)}`;
  const member = (kind: "account" | "guest", id: string) => derive(identitySecret, `${kind}:${id}`);
  return {
    origin,
    secure,
    cookieSecret,
    cookieName: secure ? "__Host-adxc.presence" : "adxc.presence",
    async heartbeat(actor: string | null, guest: string) {
      const reply = await withTimeout(input.redis.send("EVAL", [
        HEARTBEAT, "1", key, actor ? member("account", actor) : member("guest", guest),
        actor ? member("guest", guest) : "", String(activeWindowMs), String(bucketTtlMs), String(maxMembers),
      ]), 1000);
      if (typeof reply !== "number" || !Number.isSafeInteger(reply) || reply <= 0 || reply >= maxMembers)
        throw Error("PRESENCE_UNAVAILABLE");
      return reply;
    },
  };
}
export type PresenceService = ReturnType<typeof createRedisPresence>;

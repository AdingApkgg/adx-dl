import { expect, test } from "bun:test";
import { RedisClient } from "bun";
import { Hono } from "hono";
import type { AppEnv } from "../app-env";
import { presenceRoutes } from "../api/presence";
import { testRedisUrl } from "../testing/services";
import { createRedisPresence, type PresenceService } from "./service";

const origin = "https://community.example.test";
const secret = "test-presence-secret-01";
const path = "/presence/heartbeat";

function appFor(presence: PresenceService) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("services", { presence } as never);
    const id = c.req.header("x-test-account");
    c.set("auth", id ? { user: { id } } as never : null);
    await next();
  });
  app.get("/", c => c.html("<html></html>"));
  app.route("/presence", presenceRoutes);
  return app;
}

function heartbeat(app: ReturnType<typeof appFor>, options: { cookie?: string; account?: string; requestOrigin?: string } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  if (options.requestOrigin !== "") headers.set("origin", options.requestOrigin ?? origin);
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.account) headers.set("x-test-account", options.account);
  return app.request(path, { method: "POST", headers, body: "{}" });
}

function cookieHeader(response: Response) {
  const cookie = response.headers.get("set-cookie");
  if (!cookie) throw Error("Expected a presence cookie");
  return cookie;
}

test("independent web instances share counts, consolidate an anonymous login, and expire stale visitors", async () => {
  const redis = new RedisClient(testRedisUrl());
  await redis.connect();
  const key = `test:presence:${crypto.randomUUID()}`;
  const one = appFor(createRedisPresence({ redis, key, origin, secret }));
  const two = appFor(createRedisPresence({ redis, key, origin, secret }));
  try {
    expect((await one.request("/")).headers.get("set-cookie")).toBeNull();
    const first = await heartbeat(one);
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    expect(await first.json()).toEqual({ online: 1 });
    const guestCookie = cookieHeader(first);
    expect(guestCookie).toContain("HttpOnly");
    expect(guestCookie).toContain("Secure");
    expect(guestCookie).toContain("SameSite=Lax");
    const cookie = guestCookie.split(";", 1)[0];
    const next = await heartbeat(two, { cookie });
    expect(await next.json()).toEqual({ online: 1 });
    expect(next.headers.get("set-cookie")).toBeNull();

    const guest = await heartbeat(two);
    expect(await guest.json()).toEqual({ online: 2 });
    expect(cookieHeader(guest)).toContain("HttpOnly");
    expect(await (await heartbeat(one, { cookie, account: "account-first" })).json()).toEqual({ online: 2 });
    expect(await (await heartbeat(two, { account: "account-first" })).json()).toEqual({ online: 2 });
    expect(await (await heartbeat(one, { account: "account-other" })).json()).toEqual({ online: 3 });

    await redis.send("ZADD", [key, "1", "expired-fixture"]);
    expect(await (await heartbeat(two, { account: "account-other" })).json()).toEqual({ online: 3 });
    expect(await redis.send("ZCARD", [key])).toBe(3);
    expect(await redis.send("TTL", [key])).toBeGreaterThan(0);
    const entries = await redis.send("ZRANGE", [key, "0", "-1"]) as string[];
    expect(entries.every(entry => /^[a-f0-9]{64}$/u.test(entry))).toBe(true);
  } finally {
    await redis.send("DEL", [key]);
    redis.close();
  }
});

test("wrong origins and Redis failure return an error without a fabricated count", async () => {
  let calls = 0;
  const presence = createRedisPresence({
    origin, secret,
    redis: { async send() { calls++; throw Error("fixture unavailable"); } },
  });
  const app = appFor(presence);
  for (const requestOrigin of ["", "https://other.example.test"]) {
    const response = await heartbeat(app, { requestOrigin });
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  }
  expect(calls).toBe(0);
  const unavailable = await heartbeat(app);
  expect(unavailable.status).toBe(503);
  expect(unavailable.headers.get("cache-control")).toBe("private, no-store");
  expect(await unavailable.json()).not.toHaveProperty("online");
  expect(calls).toBe(1);
});

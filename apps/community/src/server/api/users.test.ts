import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { DEFAULT_LIVE_PROFILE_SETTINGS, type LiveLocation, type LiveProfileSettings } from "@/shared/live-profile";

import { exportTestUserIds } from "../testing/user-public-ids";
import { createApp } from "../app";
import { shortId } from "../auth/short-id";
import { profiles, user } from "../db/schema";
import { createRedisLiveProfile } from "../location/live-profile";
import { testAppDeps } from "../testing/app-deps";
import { createTestAuth, currentUserId, googleProfile, signInWithGoogle } from "../testing/auth";
import { Browser } from "../testing/auth-browser";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";

beforeAll(async () => {
  await resetTestDatabase();
}, 30_000);

function newApp() {
  return createApp(testAppDeps({ auth: createTestAuth().auth }).deps);
}

describe("GET /api/v1/users/:id", () => {
  test("不用登录：给出 id、昵称、头像、简介、注册时间，别的字段（邮箱之类）一概不给", async () => {
    const app = newApp();
    const owner = new Browser(app);
    await signInWithGoogle(owner, googleProfile({ name: "阿丁", email: "ading@gmail.com" }));
    const id = await currentUserId(owner);
    await owner.request("PATCH", "/api/v1/me/profile", { body: { bio: "写谱的\n也打歌" } });

    await exportTestUserIds();
    const res = await app.request(`/api/v1/users/${id}`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id,
      publicId: expect.stringMatching(/^[1-9][0-9]*$/),
      status: "active",
      name: "阿丁",
      image: null,
      bio: "写谱的\n也打歌",
      createdAt: expect.any(String),
      chatRequestPolicy: "off",
      hasLiveProfile: false,
    });
  });

  test("还没写过简介：bio 是空串", async () => {
    const app = newApp();
    const owner = new Browser(app);
    await signInWithGoogle(owner, googleProfile());

    await exportTestUserIds();
    const res = await app.request(`/api/v1/users/${await currentUserId(owner)}`);

    expect(((await res.json()) as { bio: string }).bio).toBe("");
  });

  test("旧个人资料不会授权实时分享或公开旧位置", async () => {
    const app = newApp();
    const owner = new Browser(app);
    await signInWithGoogle(owner, googleProfile());
    const id = await currentUserId(owner);
    await testDbHandle().db.insert(profiles).values({ userId: id, countryRegion: "Singapore", showCountryRegion: true });
    await exportTestUserIds();
    const visitor = new Browser(app);
    const published = await visitor.request("GET", `/api/v1/users/${id}`);
    expect(published.headers.get("cache-control")).toBe("private, no-store");
    expect(published.json.hasLiveProfile).toBe(false);
    expect(published.text).not.toContain("Singapore");
    expect(published.json).not.toHaveProperty("liveProfile");
    expect((await visitor.request("GET", `/api/v1/users/${id}/live`)).json).toEqual({ live: null, freshForMs: 0 });
    expect((await owner.request("GET", "/api/v1/me/profile")).json.liveProfile).toEqual(DEFAULT_LIVE_PROFILE_SETTINGS);
  });

  // 冷静期里主页只显示"该用户正在注销"（spec 第 10.5 节），昵称和简介不再公开。
  test("正在注销的用户：只给出 id 和状态", async () => {
    const app = newApp();
    const owner = new Browser(app);
    await signInWithGoogle(owner, googleProfile({ name: "要走的人" }));
    const id = await currentUserId(owner);
    await owner.request("PATCH", "/api/v1/me/profile", { body: { bio: "再见", liveProfile: { country: true, os: true } } });
    await testDbHandle().db.update(user).set({ status: "pending_deletion" }).where(eq(user.id, id));

    await exportTestUserIds();
    const res = await app.request(`/api/v1/users/${id}`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id, publicId: expect.stringMatching(/^[1-9][0-9]*$/), status: "pending_deletion" });
  });

  test("格式对但不存在的 id、格式不对的 id：都是 404", async () => {
    const app = newApp();

    for (const id of [shortId(), "ABC2345678", "abc234567", "abc234567o", "%27%20or%201%3D1"]) {
      await exportTestUserIds();
    const res = await app.request(`/api/v1/users/${id}`);
      expect(res.status, id).toBe(404);
      expect(await res.json(), id).toEqual({ error: { code: "NOT_FOUND", message: "User not found" } });
    }
  });
});

describe("live profile", () => {
  const ipLocation = { countryCode: "CN", region: "广东省", city: "深圳市" };
  const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36";
  async function fixture(lookup: (_ip: string) => Promise<LiveLocation | null> = async () => ipLocation) {
    const records = new Map<string, string>();
    const { deps } = testAppDeps({ auth: createTestAuth().auth });
    deps.services.ipCountryLookup = lookup;
    deps.services.liveProfile = createRedisLiveProfile({
      secret: "fixtures-only",
      redis: {
        async send(command, [key = "", value = "", evaluateKey = ""]) {
          if (command === "SET") records.set(key, value);
          if (command === "DEL") records.delete(key);
          if (command === "EVAL") {
            const saved = records.get(evaluateKey);
            return saved ? [saved, 60_000] : [];
          }
          return "OK";
        },
      },
    });
    const app = createApp(deps);
    const owner = new Browser({
      request: input => app.request(input, undefined, { incoming: { socket: { remoteAddress: "127.0.0.1" } } }),
    }, { ip: "8.8.8.8", userAgent });
    await signInWithGoogle(owner, googleProfile());
    const id = await currentUserId(owner);
    await exportTestUserIds();
    const headers = { "x-astrodx-actor": id };
    const visitor = new Browser(app);
    const update = (liveProfile: Partial<LiveProfileSettings>) =>
      owner.request("PATCH", "/api/v1/me/profile", { body: { liveProfile } });
    const publish = (body = {}) => owner.request("POST", "/api/v1/me/profile/live", { headers, body });
    const read = () => visitor.request("GET", `/api/v1/users/${id}/live`);
    return { records, app, owner, id, headers, update, publish, read, visitor };
  }

  test("authorizes each item independently, caps precision, verifies the actor, and expires offline", async () => {
    const { app, owner, id, headers, records, update, publish, read, visitor } = await fixture();
    expect((await publish()).status).toBe(204);
    expect(records.size).toBe(0);
    expect((await read()).json).toEqual({ live: null, freshForMs: 0 });

    expect((await owner.request("PATCH", "/api/v1/me/profile", { body: { liveProfile: { country: true, region: true } } })).status).toBe(400);
    expect((await update({ country: true, os: true, precision: "region" })).status).toBe(200);
    expect((await owner.request("POST", "/api/v1/me/profile/live", { body: {} })).status).toBe(403);
    expect((await owner.request("POST", "/api/v1/me/profile/live", {
      headers: { "x-astrodx-actor": "other-actor" }, body: { gpsCountryCode: "JP" },
    })).status).toBe(403);
    expect((await owner.request("POST", "/api/v1/me/profile/live", { headers, body: { latitude: 22.54 } })).status).toBe(400);
    expect((await visitor.request("POST", "/api/v1/me/profile/live", { headers, body: {} })).status).toBe(401);
    expect((await publish()).status).toBe(204);
    const reply = await read();
    expect(reply.headers.get("cache-control")).toBe("private, no-store");
    expect(reply.json).toEqual({ live: { countryCode: "CN", region: "广东省", city: null, os: "Windows", browser: null }, freshForMs: 60_000 });
    expect(reply.text).not.toContain("8.8.8.8");
    expect(reply.text).not.toContain("User-Agent");
    const staticResponse = await app.request(`/api/v1/users/${id}`);
    const staticProfile = await staticResponse.json();
    expect(staticProfile).toHaveProperty("hasLiveProfile", true);
    expect(staticProfile).not.toHaveProperty("liveProfile");
    expect(staticProfile).not.toHaveProperty("countryCode");

    await update({ country: false, os: false, browser: true });
    expect((await read()).json).toEqual({ live: null, freshForMs: 0 });
    expect((await publish({ gpsCountryCode: "JP" })).status).toBe(204);
    expect((await read()).json).toEqual({ live: { countryCode: null, region: null, city: null, os: null, browser: "Chrome" }, freshForMs: 60_000 });
    records.clear();
    expect((await read()).json).toEqual({ live: null, freshForMs: 0 });
  });

  test("a delayed publication cannot reappear after disabling and re-enabling the feature", async () => {
    const preferencesRead = Promise.withResolvers<void>();
    const pendingLocation = Promise.withResolvers<LiveLocation>();
    let hold = false;
    const { id, update, publish, read } = await fixture(async () => {
      if (!hold) return ipLocation;
      preferencesRead.resolve();
      return pendingLocation.promise;
    });
    await update({ country: true, precision: "city" });
    expect((await publish()).status).toBe(204);
    expect((await read()).json.live?.city).toBe("深圳市");

    // Pause a second publication after its authoritative read and change the policy twice.
    hold = true;
    const oldPublication = publish();
    await preferencesRead.promise;
    try {
      expect((await update({ country: false, precision: "country" })).status).toBe(200);
      expect((await update({ country: true })).status).toBe(200);
    } finally {
      pendingLocation.resolve(ipLocation);
    }
    expect((await oldPublication).status).toBe(204);
    expect((await read()).json).toEqual({ live: null, freshForMs: 0 });
    expect((await publish({ gpsCountryCode: "JP" })).status).toBe(204);
    expect((await read()).json).toEqual({ live: { countryCode: "JP", region: null, city: null, os: null, browser: null }, freshForMs: 60_000 });
    await testDbHandle().db.update(user).set({ status: "pending_deletion" }).where(eq(user.id, id));
    expect((await read()).json).toEqual({ live: null, freshForMs: 0 });
  });
});

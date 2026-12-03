import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { exportTestUserIds } from "../testing/user-public-ids";
import { createApp } from "../app";
import { shortId } from "../auth/short-id";
import { user } from "../db/schema";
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

  test("国家或地区默认私有，显式公开后可隐藏或清空", async () => {
    const app = newApp();
    const owner = new Browser(app, { country: "JP" });
    await signInWithGoogle(owner, googleProfile());
    const id = await currentUserId(owner);
    await exportTestUserIds();
    const visitor = new Browser(app);
    const readPublic = () => visitor.request("GET", `/api/v1/users/${id}`);
    const readOwner = () => owner.request("GET", "/api/v1/me/profile");
    const save = (body: { countryRegion?: string; showCountryRegion?: boolean; bio?: string }) =>
      owner.request("PATCH", "/api/v1/me/profile", { body });

    const initiallyPrivate = await save({ countryRegion: "  Côte   d’Ivoire  " });
    expect(initiallyPrivate.status).toBe(200);
    expect(initiallyPrivate.json).toMatchObject({ countryRegion: "Côte d’Ivoire", showCountryRegion: false });
    const hidden = await readPublic();
    expect(hidden.status).toBe(200);
    expect(hidden.headers.get("cache-control")).toBe("private, no-store");
    expect(hidden.json).not.toHaveProperty("countryRegion");
    expect(hidden.json).not.toHaveProperty("showCountryRegion");
    expect(hidden.text).not.toContain("Côte d’Ivoire");

    expect((await save({ showCountryRegion: true })).status).toBe(200);
    const published = await readPublic();
    expect(published.headers.get("cache-control")).toBe("private, no-store");
    expect(published.json.countryRegion).toBe("Côte d’Ivoire");
    expect(published.json).not.toHaveProperty("showCountryRegion");

    expect((await save({ showCountryRegion: false })).status).toBe(200);
    expect((await save({ bio: "只改简介" })).json).toMatchObject({ countryRegion: "Côte d’Ivoire", showCountryRegion: false });
    expect((await readOwner()).json).toMatchObject({ countryRegion: "Côte d’Ivoire", showCountryRegion: false });
    expect((await readPublic()).json).not.toHaveProperty("countryRegion");

    expect((await save({ countryRegion: "", showCountryRegion: true })).status).toBe(200);
    expect((await readOwner()).json).toMatchObject({ countryRegion: "", showCountryRegion: true });
    expect((await readPublic()).json).not.toHaveProperty("countryRegion");
  });

  // 冷静期里主页只显示"该用户正在注销"（spec 第 10.5 节），昵称和简介不再公开。
  test("正在注销的用户：只给出 id 和状态", async () => {
    const app = newApp();
    const owner = new Browser(app);
    await signInWithGoogle(owner, googleProfile({ name: "要走的人" }));
    const id = await currentUserId(owner);
    await owner.request("PATCH", "/api/v1/me/profile", { body: { bio: "再见", countryRegion: "Singapore", showCountryRegion: true } });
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

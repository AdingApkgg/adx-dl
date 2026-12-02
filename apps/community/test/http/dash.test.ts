import { afterAll, beforeAll, expect, test } from "bun:test";
import { makeSignature } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { CHART_GIB, DEFAULT_CHART_QUOTA_BYTES } from "../../src/shared/charts";

import { shortId } from "../../src/server/auth/short-id";
import {
  avatarCas, avatarCasObjects, chartPublications, chartPublicIds, charts, chartVersions, session, user,
  userAvatars, userPublicIds,
} from "../../src/server/db/schema";
import { prepareTestQueues } from "../../src/server/testing/test-boss";
import { testDbHandle } from "../../src/server/testing/test-db";
import { exportTestUserIds } from "../../src/server/testing/user-public-ids";
import { HTTP_TEST_AUTH_SECRET, type RunningServer, startBuiltServer } from "./server";

async function seedIdentity(name: string) {
  const { db } = testDbHandle();
  const id = shortId();
  const email = `${id}@private-admin-fixture.invalid`;
  await db.insert(user).values({ id, name, email });
  const token = crypto.randomUUID().replaceAll("-", "");
  await db.insert(session).values({ token, userId: id, expiresAt: new Date(Date.now() + 86400000) });
  await exportTestUserIds();
  const [identity] = await db.select().from(userPublicIds).where(eq(userPublicIds.userId, id));
  if (!identity) throw new Error("Expected durable public user identifier");
  const signed = `${token}.${await makeSignature(token, HTTP_TEST_AUTH_SECRET)}`;
  return { id, email, publicId: identity.publicId.toString(), cookie: `adxc.session_token=${encodeURIComponent(signed)}` };
}
let server: RunningServer;
let admin: Awaited<ReturnType<typeof seedIdentity>>;
let ordinary: Awaited<ReturnType<typeof seedIdentity>>;
beforeAll(async () => {
  await prepareTestQueues();
  admin = await seedIdentity("HTTP dashboard administrator");
  ordinary = await seedIdentity("HTTP dashboard ordinary user");
  server = await startBuiltServer({ COMMUNITY_ADMIN_PUBLIC_IDS: admin.publicId });
}, 60000);
afterAll(async () => { await server?.stop(); });

function expectPrivate(response: Response, path: string) {
  expect(response.headers.get("cache-control"), path).toBe("private, no-store");
  expect(response.headers.get("x-robots-tag"), path).toBe("noindex, nofollow");
}

test("anonymous dashboard documents and data responses stay private in each locale", async () => {
  for (const prefix of ["", "/en", "/ja"]) for (const suffix of ["", "/users", "/charts", "/media", "/status", "/reports"]) {
    const path = `${prefix}/dash${suffix}`;
    const document = await fetch(server.url(path), { redirect: "manual" });
    expect(document.status, path).toBe(302);
    const destination = new URL(document.headers.get("location")!, server.origin);
    expect(destination.pathname).toBe(`${prefix}/login`);
    expect(destination.searchParams.get("next")).toBe(path);
    expectPrivate(document, path);
    await document.text();
    const data = await fetch(server.url(`${path}.data`), { redirect: "manual" });
    expectPrivate(data, `${path}.data`);
    expect(await data.text()).not.toContain("HTTP dashboard administrator");
  }
});

test("ordinary sessions cannot read dashboard documents, single-fetch data or administrative APIs", async () => {
  for (const prefix of ["", "/en", "/ja"]) for (const suffix of ["", "/users", "/charts", "/media", "/status", "/reports"]) {
    const path = `${prefix}/dash${suffix}`;
    for (const extension of ["", ".data"]) {
      const response = await fetch(server.url(`${path}${extension}`), { headers: { cookie: ordinary.cookie }, redirect: "manual" });
      expect(response.status, `${path}${extension}`).toBe(403);
      expectPrivate(response, `${path}${extension}`);
      const body = await response.text();
      expect(body).not.toContain(admin.email);
      expect(body).not.toContain("管理员 #");
      expect(body).not.toContain("HTTP dashboard administrator");
    }
  }
  for (const endpoint of ["access", "overview", "users", "charts", "media", "status", "reports"]) {
    const response = await fetch(server.url(`/api/v1/dash/${endpoint}`), { headers: { cookie: ordinary.cookie } });
    expect(response.status, endpoint).toBe(403);
    expectPrivate(response, endpoint);
    expect(await response.json()).toEqual({ error: { code: "FORBIDDEN", message: "Forbidden" } });
  }
});

test("authorized users read localized dashboard documents and data with no-store/noindex headers", async () => {
  for (const prefix of ["", "/en", "/ja"]) for (const suffix of ["", "/users", "/charts", "/media"]) {
    const path = `${prefix}/dash${suffix}`;
    for (const extension of ["", ".data"]) {
      const response = await fetch(server.url(`${path}${extension}`), { headers: { cookie: admin.cookie } });
      expect(response.status, `${path}${extension}`).toBe(200);
      expectPrivate(response, `${path}${extension}`);
      const body = await response.text();
      expect(body).not.toContain(ordinary.email);
      if (!extension) {
        expect(body).toContain('<meta name="robots" content="noindex, nofollow"/>');
        expect(body).toContain(`${prefix}/dash/users`);
        expect(body).toContain(`${prefix}/dash/charts`);
        expect(body).toContain(`${prefix}/dash/media`);
      }
    }
  }
});

test("only the administrator can set an individual chart quota and reset it to 10 GiB", async () => {
  const endpoint = server.url(`/api/v1/dash/users/${ordinary.publicId}/quota`);
  const update = (quotaBytes: number | null, cookie = admin.cookie, origin = server.origin) => fetch(endpoint, {
    method: "PUT", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify({ quotaBytes }),
  });
  const read = async () => {
    const response = await fetch(server.url("/api/v1/dash/users?limit=50"), { headers: { cookie: admin.cookie } });
    expect(response.status).toBe(200);
    return (await response.json() as { items: Array<{ publicId: string }> }).items.find(item => item.publicId === ordinary.publicId);
  };
  try {
    expect(await read()).toMatchObject({ chartQuotaBytes: DEFAULT_CHART_QUOTA_BYTES, chartQuotaOverrideBytes: null });
    expect((await update(CHART_GIB, ordinary.cookie)).status).toBe(403);
    expect((await update(CHART_GIB, admin.cookie, "https://foreign.example.test")).status).toBe(403);
    expect((await update(-1)).status).toBe(400);
    const paused = await update(0);
    expect(paused.status).toBe(200);
    expect(await paused.json()).toEqual({ chartQuotaBytes: 0, chartQuotaOverrideBytes: 0 });
    const set = await update(2 * CHART_GIB);
    expect(set.status).toBe(200);
    expect(await read()).toMatchObject({ chartQuotaBytes: 2 * CHART_GIB, chartQuotaOverrideBytes: 2 * CHART_GIB });
  } finally {
    const reset = await update(null);
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ chartQuotaBytes: DEFAULT_CHART_QUOTA_BYTES, chartQuotaOverrideBytes: null });
  }
});

test("media library finds B2 chart files, previews and avatars and lists a shared key once", async () => {
  const { db } = testDbHandle();
  const hash = () => crypto.randomUUID().replaceAll("-", "").repeat(2);
  const [text, audio, webp, avif, pair] = [hash(), hash(), hash(), hash(), hash()];
  const title = "Media library CAS fixture";
  const [chart] = await db.insert(charts).values({ ownerId: admin.id, title }).returning();
  try {
    const [version] = await db.insert(chartVersions).values({
      chartId: chart.id,
      ordinal: 1,
      maidataMd5Base64: "AAAAAAAAAAAAAAAAAAAAAA==",
      summary: { title, artist: "", maidataMd5Base64: "AAAAAAAAAAAAAAAAAAAAAA==",
        difficulties: [], warnings: [], audio: null, hasCover: false },
      casManifest: {
        format: 1, archiveSha256: hash(), sourceSize: 200,
        files: [
          { path: "Nested/maidata.txt", sha256: text, key: `${text}.txt`, size: 50 },
          { path: "cover.webp", sha256: webp, key: `${webp}.webp`, size: 60 },
        ],
        preview: [
          { role: "maidata", sha256: text, key: `${text}.txt`, size: 50, mime: "text/plain" },
          { role: "audio", sha256: audio, key: `${audio}.mp3`, size: 90, mime: "audio/mpeg" },
        ],
      },
    }).returning();
    await db.update(charts).set({ currentVersionId: version.id }).where(eq(charts.id, chart.id));
    await db.insert(chartPublicIds).values({ chartId: chart.id });
    await db.insert(chartPublications).values({
      chartId: chart.id, versionId: version.id, title, artist: "", publishedAt: new Date(), updatedAt: new Date(),
    });
    await db.insert(avatarCasObjects).values({ id: pair, webpSha256: webp, webpSize: 60, avifSha256: avif, avifSize: 70 });
    await db.insert(userAvatars).values({ userId: admin.id, revision: 1 });
    await db.insert(avatarCas).values({ userId: admin.id, objectId: pair, sourceSha256: hash() });

    async function get(query: string) {
      const path = `/api/v1/dash/media?${query}`;
      const response = await fetch(server.url(path), { headers: { cookie: admin.cookie } });
      expect(response.status, path).toBe(200);
      expectPrivate(response, path);
      return response.json();
    }
    const origin = "https://adxc-s3.saop.cc";
    expect(await get("kind=chart-file&q=nested/MAIDATA")).toMatchObject({
      items: [{ key: `${text}.txt`, kinds: ["chart-file", "preview"], size: 50, referenceCount: 1, bucket: "adxc-files",
        url: `${origin}/${text}.txt` }],
      hasNext: false,
    });
    const previews = (await get(`kind=preview&q=${encodeURIComponent(title)}`)).items;
    expect(previews).toHaveLength(2);
    expect(previews).toContainEqual(expect.objectContaining({ key: `${audio}.mp3`, mime: "audio/mpeg" }));
    const avatars = (await get("kind=avatar&q=dashboard%20administrator")).items;
    expect(avatars).toHaveLength(2);
    expect(avatars).toContainEqual(expect.objectContaining({
      url: `${origin}/${webp}.webp`, mime: "image/webp", referenceCount: 2,
    }));
    expect(avatars).toContainEqual(expect.objectContaining({ url: `${origin}/${avif}.avif`, mime: "image/avif" }));
    expect((await get(`q=${text}`)).items).toHaveLength(1);
    expect((await get(`q=${text}&page=2`)).items).toHaveLength(0);
    const page = await fetch(server.url(`/dash/media?kind=preview&q=${audio}`), { headers: { cookie: admin.cookie } });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain(`${origin}/${audio}.mp3`);

    const textDetail = await fetch(server.url(`/api/v1/dash/media/${text}.txt`), { headers: { cookie: admin.cookie } });
    expect(textDetail.status).toBe(200);
    const textData = await textDetail.json();
    expect(textData).toMatchObject({ referenceCount: 1, references: [{ kind: "chart", name: title }] });
    const textUses = textData.references[0].uses;
    expect(textUses).toHaveLength(2);
    expect(textUses).toContainEqual({ kind: "preview", label: "maidata" });
    expect(textUses).toContainEqual({ kind: "chart-file", label: "Nested/maidata.txt" });
    const detailPath = `/api/v1/dash/media/${webp}.webp`;
    const detail = async () => {
      const response = await fetch(server.url(detailPath), { headers: { cookie: admin.cookie } });
      expect(response.status).toBe(200);
      expectPrivate(response, detailPath);
      return response.json();
    };
    const put = (note: string, cookie = admin.cookie, originHeader = server.origin, path = detailPath) =>
      fetch(server.url(`${path}/note`), { method: "PUT", headers: { cookie, origin: originHeader,
        "content-type": "application/json" }, body: JSON.stringify({ note }) });
    expect(await detail()).toMatchObject({
      note: "", referenceCount: 2,
      references: [
        { kind: "chart", name: title, uses: [{ kind: "chart-file", label: "cover.webp" }] },
        { kind: "user", publicId: admin.publicId, uses: [{ kind: "avatar", label: "WebP" }] },
      ],
    });
    expect((await fetch(server.url(detailPath), { headers: { cookie: ordinary.cookie } })).status).toBe(403);
    expect((await put("not an admin", ordinary.cookie)).status).toBe(403);
    expect((await put("wrong origin", admin.cookie, "https://example.invalid")).status).toBe(403);
    expect((await put("x".repeat(1001))).status).toBe(400);
    expect((await put("unknown object", admin.cookie, server.origin, `/api/v1/dash/media/${hash()}.webp`)).status).toBe(404);
    expect(await (await put(" Check on next release ")).json()).toEqual({ note: "Check on next release" });
    expect((await detail()).note).toBe("Check on next release");
    const document = await fetch(server.url(`/dash/media/${webp}.webp`), { headers: { cookie: admin.cookie } });
    expect(document.status).toBe(200);
    expect(await document.text()).toContain("Check on next release");
    expect((await put("")).status).toBe(200);
    expect((await detail()).note).toBe("");

    await db.update(userAvatars).set({ suspendedAt: new Date() }).where(eq(userAvatars.userId, admin.id));
    expect((await get(`kind=avatar&q=${webp}`)).items).toHaveLength(0);
    const suspended = await detail();
    expect(suspended.referenceCount).toBe(2);
    expect(suspended.references[1]).toMatchObject({ kind: "user", publicId: null });
  } finally {
    await db.execute(sql`delete from dash_media_notes where key = ${`${webp}.webp`}`);
    await db.delete(chartPublications).where(eq(chartPublications.chartId, chart.id));
    await db.delete(chartPublicIds).where(eq(chartPublicIds.chartId, chart.id));
    await db.update(charts).set({ currentVersionId: null }).where(eq(charts.id, chart.id));
    await db.delete(charts).where(eq(charts.id, chart.id));
    await db.delete(avatarCas).where(eq(avatarCas.userId, admin.id));
    await db.delete(userAvatars).where(eq(userAvatars.userId, admin.id));
    await db.delete(avatarCasObjects).where(eq(avatarCasObjects.id, pair));
  }
});

test("private collection documents and APIs are no-store even when anonymous", async () => {
  for (const prefix of ["", "/en", "/ja"]) for (const name of ["favorites", "reports"]) {
    const path = `${prefix}/me/${name}`;
    const response = await fetch(server.url(path), { redirect: "manual" });
    expect(response.status).toBe(302); expectPrivate(response, path); await response.text();
    const api = await fetch(server.url(`/api/v1/me/${name}`));
    expect(api.status).toBe(401); expectPrivate(api, name); await api.text();
  }
});

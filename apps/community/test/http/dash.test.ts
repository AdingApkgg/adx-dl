import { afterAll, beforeAll, expect, test } from "bun:test";
import { makeSignature } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { CHART_GIB, DEFAULT_CHART_QUOTA_BYTES } from "../../src/shared/charts";

import { shortId } from "../../src/server/auth/short-id";
import {
  avatarCas, avatarCasObjects, chartModerations, chartPublications, chartPublicIds, charts, chartVersions, session, user,
  userAvatars, userPublicIds,
} from "../../src/server/db/schema";
import type { DashChartsPage } from "../../src/shared/dash";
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

test("user directory searches literally and preserves filters across keyset pages", async () => {
  async function read(query: string) {
    const path = `/api/v1/dash/users?${query}`;
    const response = await fetch(server.url(path), { headers: { cookie: admin.cookie } });
    expect(response.status).toBe(200);
    expectPrivate(response, path);
    const body = await response.text();
    expect(body).not.toContain(ordinary.email);
    return JSON.parse(body) as { items: Array<{ publicId: string }>; nextCursor: string | null };
  }
  const filters = "q=HTTP+DashBoard&status=active&quota=default&limit=1";
  const first = await read(filters);
  expect(first.items.map(item => item.publicId)).toEqual([admin.publicId]);
  expect(first.nextCursor).toBe(admin.publicId);
  const second = await read(`${filters}&cursor=${first.nextCursor}`);
  expect(second.items.map(item => item.publicId)).toEqual([ordinary.publicId]);
  expect(second.nextCursor).toBeNull();
  for (const q of [ordinary.publicId, `#${ordinary.publicId}`]) {
    expect((await read(`q=${encodeURIComponent(q)}`)).items.map(item => item.publicId)).toEqual([ordinary.publicId]);
  }
  expect((await read("q=%25")).items).toHaveLength(0);
  expect((await read("q=ordinary+user&status=pending_deletion")).items).toHaveLength(0);
  const invalid = await fetch(server.url("/api/v1/dash/users?quota=other"), { headers: { cookie: admin.cookie } });
  expect(invalid.status).toBe(400);
});

test("only the administrator can set an individual chart quota and reset it to 10 GiB", async () => {
  const endpoint = server.url(`/api/v1/dash/users/${ordinary.publicId}/quota`);
  const update = (quotaBytes: number | null, cookie = admin.cookie, origin = server.origin) => fetch(endpoint, {
    method: "PUT", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify({ quotaBytes }),
  });
  const read = async (quota?: string) => {
    const query = new URLSearchParams({ q: `#${ordinary.publicId}` });
    if (quota) query.set("quota", quota);
    const response = await fetch(server.url(`/api/v1/dash/users?${query}`), { headers: { cookie: admin.cookie } });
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
    expect(await read("at_limit")).toMatchObject({ chartQuotaBytes: 0 });
    expect(await read("near_limit")).toBeUndefined();
    expect(await read("default")).toBeUndefined();
    const set = await update(2 * CHART_GIB);
    expect(set.status).toBe(200);
    expect(await read()).toMatchObject({ chartQuotaBytes: 2 * CHART_GIB, chartQuotaOverrideBytes: 2 * CHART_GIB });
  } finally {
    const reset = await update(null);
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ chartQuotaBytes: DEFAULT_CHART_QUOTA_BYTES, chartQuotaOverrideBytes: null });
  }
  expect(await read("default")).toMatchObject({ chartQuotaOverrideBytes: null });
  expect(await read("custom")).toBeUndefined();
});

test("chart search uses only public metadata and preserves status filtering across cursors", async () => {
  const { db } = testDbHandle();
  const token = crypto.randomUUID();
  const match = `%_${token}`;
  const privateTitle = `Private chart edit ${token}`;
  const moderatedId = crypto.randomUUID();
  const chartIds: string[] = [];
  const now = new Date();
  const hash = "a".repeat(64);
  const maidataMd5Base64 = "AAAAAAAAAAAAAAAAAAAAAA==";
  async function publish(title: string, artist: string) {
    const [chart] = await db.insert(charts).values({ ownerId: admin.id, title: privateTitle }).returning();
    chartIds.push(chart.id);
    const [version] = await db.insert(chartVersions).values({
      chartId: chart.id, ordinal: 1, maidataMd5Base64,
      summary: { title, artist, maidataMd5Base64, difficulties: [], warnings: [], audio: null, hasCover: false },
      casManifest: {
        format: 1, archiveSha256: hash, sourceSize: 20,
        files: [{ path: "maidata.txt", sha256: hash, key: `${hash}.txt`, size: 20 }],
        preview: [{ role: "maidata", sha256: hash, key: `${hash}.txt`, size: 20, mime: "text/plain" }],
      },
    }).returning();
    await db.insert(chartPublications).values({ chartId: chart.id, versionId: version.id, title, artist, publishedAt: now, updatedAt: now });
    const [identity] = await db.insert(chartPublicIds).values({ chartId: chart.id }).returning();
    return identity.publicId.toString();
  }
  const request = (params: Record<string, string>, cookie = admin.cookie) =>
    fetch(server.url(`/api/v1/dash/charts?${new URLSearchParams(params)}`), { headers: { cookie } });
  async function page(params: Record<string, string>) {
    const response = await request(params);
    expect(response.status).toBe(200);
    expectPrivate(response, "/api/v1/dash/charts");
    return await response.json() as DashChartsPage;
  }
  try {
    const firstId = await publish(`First ${match}`, "");
    const secondId = await publish("Second publication", `Artist ${match}`);
    const [removed] = await db.insert(chartPublicIds).values({ chartId: moderatedId }).returning();
    const date = now.toISOString();
    await db.insert(chartModerations).values({
      chartId: moderatedId, publicId: removed.publicId, revision: 2, createdAt: now,
      actorId: admin.id, actorPublicId: BigInt(admin.publicId), reason: "Filtered moderation fixture",
      publication: {
        title: `Removed ${match}`, artist: "", description: "", credits: "", tags: [], aliases: [], releaseNote: "",
        versionId: crypto.randomUUID(), publishedAt: date, updatedAt: date,
      },
    });
    const query = { q: match.toUpperCase(), status: "public", limit: "1" };
    const first = await page(query);
    expect(first.items.map(item => item.publicId)).toEqual([firstId]);
    expect(first.nextCursor).toBe(firstId);
    const second = await page({ ...query, cursor: firstId });
    expect(second.items.map(item => item.publicId)).toEqual([secondId]);
    expect(second.nextCursor).toBeNull();
    expect((await page({ q: `#${removed.publicId}`, status: "moderated" })).items.map(item => item.title)).toEqual([`Removed ${match}`]);
    expect((await page({ q: `#${removed.publicId}`, status: "public" })).items).toHaveLength(0);
    expect((await page({ q: privateTitle })).items).toHaveLength(0);
    expect((await page({ q: `__${token}` })).items).toHaveLength(0);
    expect((await request({ status: "unknown" })).status).toBe(400);
    expect((await request({ q: match }, ordinary.cookie)).status).toBe(403);
  } finally {
    await db.delete(chartModerations).where(eq(chartModerations.chartId, moderatedId));
    await db.delete(chartPublicIds).where(eq(chartPublicIds.chartId, moderatedId));
    for (const id of chartIds) {
      await db.delete(chartPublications).where(eq(chartPublications.chartId, id));
      await db.delete(chartVersions).where(eq(chartVersions.chartId, id));
      await db.delete(chartPublicIds).where(eq(chartPublicIds.chartId, id));
      await db.delete(charts).where(eq(charts.id, id));
    }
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
    const annotated = await get("notes=present&q=NEXT%20RELEASE&sort=references");
    expect(annotated.items).toHaveLength(1);
    expect(annotated.items[0]).toMatchObject({ key: `${webp}.webp`, note: "Check on next release", referenceCount: 2 });
    expect((await get("notes=absent&q=NEXT%20RELEASE")).items).toHaveLength(0);
    const largest = await get(`kind=preview&q=${encodeURIComponent(title)}&sort=size`);
    expect(largest.items.map((item: { size: number }) => item.size)).toEqual([90, 50]);
    const document = await fetch(server.url(`/dash/media/${webp}.webp`), { headers: { cookie: admin.cookie } });
    expect(document.status).toBe(200);
    expect(await document.text()).toContain("Check on next release");
    expect((await put("")).status).toBe(200);
    expect((await detail()).note).toBe("");
    expect((await get(`notes=absent&q=${webp}`)).items).toHaveLength(1);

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

test("feedback is public and searchable while status changes, hiding and survey publication require an administrator", async () => {
  const subject = "Feedback ticket " + crypto.randomUUID();
  const ticket = { kind: "bug", title: subject, body: "Steps to reproduce an interface problem" };
  const questions = [{ title: "Which view?", options: ["Compact", "Full"] },
    { title: "What device?", options: ["Desktop", "Phone"] }];
  const survey = { title: "Survey " + subject, body: "Help us choose a layout.", questions };
  async function request(path: string, options: { cookie?: string; method?: string; body?: object; origin?: string } = {}) {
    const { cookie, method = "GET", body, origin = server.origin } = options;
    return fetch(server.url(path), { method, headers: {
      ...(cookie ? { cookie } : {}), ...(body ? { origin, "content-type": "application/json" } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }
  const publicPath = "/api/v1/feedback", adminPath = "/api/v1/dash/feedback";
  async function overview() {
    const response = await request("/api/v1/dash/overview", { cookie: admin.cookie });
    expect(response.status).toBe(200);
    expectPrivate(response, "/api/v1/dash/overview");
    return await response.json() as { pendingFeedback: number; openSurveys: number };
  }
  async function queue(name: string) {
    const query = new URLSearchParams({ q: subject, queue: name });
    const response = await request(adminPath + "?" + query, { cookie: admin.cookie });
    expect(response.status).toBe(200);
    return response.json();
  }
  expect((await request(publicPath, { method: "POST", body: ticket })).status).toBe(401);
  expect((await request(adminPath, { cookie: ordinary.cookie })).status).toBe(403);
  expect((await request(adminPath + "?queue=hidden", { cookie: ordinary.cookie })).status).toBe(403);
  expect((await request(publicPath + "?queue=hidden")).status).toBe(400);
  expect((await request(adminPath, { method: "POST", cookie: ordinary.cookie, body: survey })).status).toBe(403);
  const baseline = await overview();

  const created = await request(publicPath, { method: "POST", cookie: ordinary.cookie, body: ticket });
  expect(created.status).toBe(201);
  const { id } = await created.json() as { id: string };
  expect(await queue("waiting")).toMatchObject({
    items: [{ id }],
    counts: { all: 1, waiting: 1, "open-surveys": 0, hidden: 0 },
  });
  expect((await overview()).pendingFeedback).toBe(baseline.pendingFeedback + 1);
  const duplicate = await request(publicPath, { method: "POST", cookie: admin.cookie, body: { ...ticket, title: subject.toUpperCase() } });
  expect(duplicate.status).toBe(200);
  expect(await duplicate.json()).toEqual({ id, existing: true });
  const search = await request(publicPath + "?" + new URLSearchParams({ q: subject, kind: "bug", status: "open" }));
  expect(search.status).toBe(200);
  expect(await search.json()).toMatchObject({ items: [{ id, title: subject, status: "open" }] });
  const document = await request("/en/feedback/" + id);
  expect(document.status).toBe(200);
  expect(await document.text()).toContain(subject);

  const handled = { revision: 1, status: "resolved", response: "Fixed in the next release.", hidden: false };
  const adminTicket = adminPath + "/" + id;
  expect((await request(adminTicket, { method: "PATCH", cookie: ordinary.cookie, body: handled })).status).toBe(403);
  expect((await request(adminTicket, { method: "PATCH", cookie: admin.cookie, body: handled, origin: "https://foreign.example.test" })).status).toBe(403);
  expect((await request(adminTicket, { method: "PATCH", cookie: admin.cookie, body: handled })).status).toBe(200);
  expect((await request(adminTicket, { method: "PATCH", cookie: admin.cookie, body: handled })).status).toBe(409);
  expect(await (await request(publicPath + "/" + id)).json()).toMatchObject({ status: "resolved", response: handled.response });
  expect((await request(adminTicket, { method: "PATCH", cookie: admin.cookie, body: { ...handled, revision: 2, hidden: true } })).status).toBe(200);
  expect((await request(publicPath + "/" + id)).status).toBe(404);
  expect((await request(adminTicket, { cookie: admin.cookie })).status).toBe(200);
  expect(await queue("hidden")).toMatchObject({
    items: [{ id, hidden: true }],
    counts: { all: 1, waiting: 0, "open-surveys": 0, hidden: 1 },
  });
  expect(await queue("waiting")).toMatchObject({ items: [] });

  const published = await request(adminPath, { method: "POST", cookie: admin.cookie, body: survey });
  expect(published.status).toBe(201);
  const { id: surveyId } = await published.json() as { id: string };
  expect(await queue("open-surveys")).toMatchObject({
    items: [{ id: surveyId, status: "open" }],
    counts: { all: 2, waiting: 0, "open-surveys": 1, hidden: 1 },
  });
  expect((await overview()).openSurveys).toBe(baseline.openSurveys + 1);
  const publicSurvey = publicPath + "/" + surveyId;
  const vote = (answers: number[], cookie?: string) =>
    request(publicSurvey + "/answers", { method: "PUT", cookie, body: { answers } });
  expect((await vote([0, 1])).status).toBe(401);
  expect((await vote([0, 5], ordinary.cookie)).status).toBe(400);
  expect((await vote([0, 1], ordinary.cookie)).status).toBe(200);
  expect((await vote([1, 0], ordinary.cookie)).status).toBe(200);
  expect(await (await request(publicSurvey)).json()).toMatchObject({ ballots: 1, answers: null, results: [[0, 1], [1, 0]] });
  expect(await (await request(publicSurvey, { cookie: ordinary.cookie })).json()).toMatchObject({ answers: [1, 0] });
  expect((await request(adminPath + "/" + surveyId, {
    method: "PATCH", cookie: admin.cookie, body: { ...handled, status: "closed" },
  })).status).toBe(200);
  expect((await vote([0, 0], ordinary.cookie)).status).toBe(409);
  expect(await queue("open-surveys")).toMatchObject({ items: [], counts: { "open-surveys": 0 } });
  const dashboard = await request("/en/dash/feedback?queue=hidden", { cookie: admin.cookie });
  expect(dashboard.status).toBe(200);
  const html = await dashboard.text();
  expect(html).toContain("Waiting tickets");
  expect(html).toContain("Open surveys");
  expect(html).toContain(subject);
  const overviewDocument = await request("/en/dash", { cookie: admin.cookie });
  expect(overviewDocument.status).toBe(200);
  const overviewHtml = await overviewDocument.text();
  expect(overviewHtml).toContain("Needs attention");
  expect(overviewHtml).toContain("/en/dash/feedback?queue=waiting");
  expect(overviewHtml).toContain("/en/dash/users?quota=near_limit");
});

test("feedback queue pagination preserves search, type and status without reusing its cursor in another queue", async () => {
  const { db } = testDbHandle();
  const marker = "Feedback page " + crypto.randomUUID();
  try {
    await db.execute(sql`
      insert into community_feedback (author_id, kind, title, body)
      select ${ordinary.id}, 'bug', ${marker} || ' ' || n, 'Fixture'
      from generate_series(1, 25) as n
    `);
    const filters = new URLSearchParams({ queue: "waiting", q: marker, kind: "bug", status: "open" });
    const read = (params: URLSearchParams) =>
      fetch(server.url("/api/v1/dash/feedback?" + params), { headers: { cookie: admin.cookie } });
    const first = await read(filters);
    expect(first.status).toBe(200);
    const page = await first.json() as { items: { id: string }[]; nextCursor: string | null };
    expect(page.items).toHaveLength(24);
    expect(page.nextCursor).toBeTruthy();
    filters.set("cursor", page.nextCursor!);
    const second = await read(filters);
    expect(second.status).toBe(200);
    const next = await second.json() as { items: { id: string }[]; nextCursor: string | null };
    expect(next.items).toHaveLength(1);
    expect(page.items.map(item => item.id)).not.toContain(next.items[0].id);
    expect(next.nextCursor).toBeNull();
    filters.set("queue", "hidden");
    expect((await read(filters)).status).toBe(400);
  } finally {
    await db.execute(sql`delete from community_feedback where author_id = ${ordinary.id} and strpos(title, ${marker}) = 1`);
  }
});

test("chart statistics count views, save actions, current likes and bookmarks and restrict trends to the dashboard", async () => {
  const { db } = testDbHandle();
  const title = "Stats fixture " + crypto.randomUUID();
  const hash = "f".repeat(64);
  const [chart] = await db.insert(charts).values({ ownerId: admin.id, title }).returning();
  try {
    const [version] = await db.insert(chartVersions).values({
      chartId: chart.id, ordinal: 1, maidataMd5Base64: "AAAAAAAAAAAAAAAAAAAAAA==",
      summary: { title, artist: "", maidataMd5Base64: "AAAAAAAAAAAAAAAAAAAAAA==",
        difficulties: [], warnings: [], audio: null, hasCover: false },
      casManifest: {
        format: 1, archiveSha256: "e".repeat(64), sourceSize: 100,
        files: [{ path: "maidata.txt", sha256: hash, key: hash + ".txt", size: 50 }],
        preview: [{ role: "maidata", sha256: hash, key: hash + ".txt", size: 50, mime: "text/plain" }],
      },
    }).returning();
    await db.update(charts).set({ currentVersionId: version.id }).where(eq(charts.id, chart.id));
    const [identity] = await db.insert(chartPublicIds).values({ chartId: chart.id }).returning();
    const id = identity.publicId.toString();
    await db.insert(chartPublications).values({
      chartId: chart.id, versionId: version.id, title, artist: "", publishedAt: new Date(), updatedAt: new Date(),
    });
    const base = "/api/v1/stats", item = base + "/charts/" + id;
    const send = (path: string, method: string, body: object, cookie?: string) => fetch(server.url(path), {
      method, body: JSON.stringify(body), headers: { ...(cookie ? { cookie } : {}), origin: server.origin, "content-type": "application/json" },
    });
    for (const metric of ["views", "downloads"]) {
      const response = await send(base + "/activity", "POST", { metric, publicIds: [id, id, "9223372036854775807"] });
      expect(response.status, await response.text()).toBe(204);
    }
    expect((await send(item + "/like", "PUT", { liked: true })).status).toBe(401);
    for (let attempt = 0; attempt < 2; attempt++) {
      const liked = await send(item + "/like", "PUT", { liked: true }, ordinary.cookie);
      expect(liked.status).toBe(200);
      expect(await liked.json()).toEqual({ liked: true, likes: 1 });
      const bookmarked = await send("/api/v1/me/favorites/" + id, "PUT", {}, ordinary.cookie);
      expect(bookmarked.status, await bookmarked.text()).toBe(200);
    }
    const current = await fetch(server.url(item), { headers: { cookie: ordinary.cookie } });
    expect(await current.json()).toEqual({ views: 1, downloads: 1, likes: 1, favorites: 1, liked: true });
    const unliked = await send(item + "/like", "PUT", { liked: false }, ordinary.cookie);
    expect(await unliked.json()).toEqual({ liked: false, likes: 0 });
    const publicStats = await fetch(server.url(base));
    expect(publicStats.status, base).toBe(200);
    const totals = await publicStats.json() as { top: Array<{ publicId: string }> };
    expect(totals.top.find(row => row.publicId === id)).toMatchObject({ title, views: 1, downloads: 1, likes: 0, favorites: 1 });
    const dashStats = "/api/v1/dash/stats?days=7&sort=likes";
    expect((await fetch(server.url(dashStats), { headers: { cookie: ordinary.cookie } })).status).toBe(403);
    const dash = await fetch(server.url(dashStats), { headers: { cookie: admin.cookie } });
    expect(dash.status, dashStats).toBe(200);
    const trend = await dash.json() as { series: Array<{ day: string }>; top: Array<{ publicId: string }> };
    expect(trend.series).toHaveLength(7);
    expect(trend.top.find(row => row.publicId === id)).toMatchObject({ likes: 1, favorites: 1 });
    expect(trend.series.at(-1)?.day).toBe(new Date().toISOString().slice(0, 10));
    const readRanking = async (query: string) => {
      const response = await fetch(server.url(base + "/leaderboard?" + query));
      expect(response.status).toBe(200);
      return (await response.json() as { items: Array<{ publicId: string; likes: number; favorites: number }> }).items;
    };
    expect((await readRanking("days=7&sort=likes")).find(row => row.publicId === id)?.likes).toBe(1);
    expect((await readRanking("days=all&sort=likes")).some(row => row.publicId === id)).toBe(false);
    expect((await readRanking("days=all&sort=favorites")).find(row => row.publicId === id)?.favorites).toBe(1);
    for (const [path, cookie, label] of [
      ["/en/stats", undefined, "Site statistics"],
      ["/en/dash/stats", admin.cookie, "Daily trends"],
      ["/en/leaderboard?days=all&sort=favorites", undefined, title],
    ]) {
      const response = await fetch(server.url(path!), { headers: cookie ? { cookie } : {} });
      expect(response.status, path).toBe(200);
      expect(await response.text()).toContain(label!);
    }
    await db.update(charts).set({ deletedAt: new Date() }).where(eq(charts.id, chart.id));
    expect((await fetch(server.url(item))).status).toBe(404);
    expect((await readRanking("days=7&sort=downloads")).some(row => row.publicId === id)).toBe(false);
  } finally {
    await db.execute(sql`delete from chart_favorites where chart_id = ${chart.id}::uuid`);
    await db.delete(chartPublications).where(eq(chartPublications.chartId, chart.id));
    await db.update(charts).set({ currentVersionId: null }).where(eq(charts.id, chart.id));
    await db.delete(chartVersions).where(eq(chartVersions.chartId, chart.id));
    await db.delete(charts).where(eq(charts.id, chart.id));
  }
});

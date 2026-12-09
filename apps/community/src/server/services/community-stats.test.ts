import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHmac, randomBytes } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { createApiClient, okJson } from "@/shared/api-client";
import type { ChartImportSummary } from "@/shared/charts";
import type { LeaderboardFilters } from "@/shared/community-stats";
import { createApp } from "../app";
import type { CasChartManifest } from "../charts/cas-manifest";
import { chartPublications, chartPublicIds, charts, chartVersions, session, user } from "../db/schema";
import { publicCasKey } from "../storage/public-cas";
import { TEST_PUBLIC_ORIGIN, testAppDeps } from "../testing/app-deps";
import { TEST_AUTH_SECRET } from "../testing/constants";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";

const db = testDbHandle().db;
const chartIds: string[] = [];
const accountIds: string[] = [];
const statsPath = "/api/v1/stats";
const utcDay = sql`(now() at time zone 'UTC')::date`;
const audio = { mime: "audio/mpeg", size: 20 };
const maidataMd5Base64 = `${"A".repeat(22)}==`;
const summary: ChartImportSummary = {
  title: "Test chart", artist: "", maidataMd5Base64, audio, hasCover: false, warnings: [],
  difficulties: [
    { difficulty: 3, level: "8", noteCount: 12, durationMs: 5000, previewSupported: true },
    { difficulty: 4, level: "10", noteCount: 12, durationMs: 5000, previewSupported: false },
    { difficulty: 5, level: "12", noteCount: 0, durationMs: 5000, previewSupported: true },
  ],
};
const maidataSha = randomBytes(32).toString("hex");
const audioSha = randomBytes(32).toString("hex");
const manifest: CasChartManifest = {
  format: 1, sourceSize: 50, archiveSha256: randomBytes(32).toString("hex"),
  files: [{ path: "maidata.txt", size: 30, sha256: maidataSha, key: publicCasKey(maidataSha, "text/plain") }],
  preview: [
    { role: "maidata", size: 30, mime: "text/plain", sha256: maidataSha, key: publicCasKey(maidataSha, "text/plain") },
    { role: "audio", ...audio, sha256: audioSha, key: publicCasKey(audioSha, audio.mime) },
  ],
};

beforeAll(resetTestDatabase, 30_000);
afterAll(async () => {
  if (chartIds.length) {
    await db.delete(charts).where(inArray(charts.id, chartIds));
    await db.delete(chartPublicIds).where(inArray(chartPublicIds.chartId, chartIds));
  }
  if (accountIds.length) await db.delete(user).where(inArray(user.id, accountIds));
});

async function release(options: { summary?: ChartImportSummary; manifest?: CasChartManifest; published?: boolean } = {}) {
  const title = `Play heat ${crypto.randomUUID()}`;
  const [chart] = await db.insert(charts).values({ title }).returning();
  chartIds.push(chart.id);
  const [version] = await db.insert(chartVersions).values({
    chartId: chart.id, ordinal: 1, maidataMd5Base64, summary: options.summary ?? summary, casManifest: options.manifest ?? manifest,
  }).returning();
  const [identity] = await db.insert(chartPublicIds).values({ chartId: chart.id }).returning();
  if (options.published !== false) {
    const now = new Date();
    await db.insert(chartPublications).values({
      chartId: chart.id, versionId: version.id, title, artist: "", publishedAt: now, updatedAt: now,
    });
  }
  await db.update(charts).set({ currentVersionId: version.id }).where(eq(charts.id, chart.id));
  return { chartId: chart.id, publicId: identity.publicId.toString(), versionId: version.id, difficulty: 3 as const, title };
}

async function login() {
  const id = crypto.randomUUID();
  const token = crypto.randomUUID();
  accountIds.push(id);
  await db.insert(user).values({ id, name: "Play heat tester", email: `${id}@private.invalid` });
  await db.insert(session).values({ userId: id, token, expiresAt: new Date(Date.now() + 60_000) });
  return { id, authorization: `Bearer ${token}.${createHmac("sha256", TEST_AUTH_SECRET).update(token).digest("base64")}` };
}

function application() {
  const app = createApp(testAppDeps().deps);
  function post(path: string, body: unknown, { authorization, ip }: { authorization?: string; ip?: string } = {}) {
    const headers = new Headers({ "content-type": "application/json", origin: TEST_PUBLIC_ORIGIN });
    if (authorization) headers.set("authorization", authorization);
    if (ip) headers.set("cf-connecting-ip", ip);
    return app.request(`${statsPath}/${path}`, { method: "POST", headers, body: JSON.stringify(body) }, {
      incoming: { socket: { remoteAddress: "127.0.0.1" } },
    });
  }
  const api = createApiClient(TEST_PUBLIC_ORIGIN, {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => app.request(new Request(input, init)),
  });
  return { api, post };
}

async function aggregates(chartId: string) {
  return (await db.execute(sql`
    select day::text, plays::int, views::int, downloads::int, likes::int, favorites::int
    from chart_daily_stats where chart_id = ${chartId} and day = ${utcDay}
  `)).rows;
}

test("play body is strict and batch activity does not accept plays", async () => {
  const { post } = application();
  const valid = { publicId: "1", versionId: crypto.randomUUID(), difficulty: 3 };
  for (const body of [
    { ...valid, score: 100 }, { ...valid, accountId: "private" }, { ...valid, paused: false },
    { ...valid, publicId: 1 }, { ...valid, publicId: "01" }, { ...valid, versionId: "not-a-uuid" },
    { ...valid, difficulty: "3" }, { ...valid, difficulty: 8 }, { ...valid, difficulty: 1.5 },
    { publicId: valid.publicId, versionId: valid.versionId }, null, [valid],
  ]) {
    expect((await post("play", body)).status).toBe(400);
  }
  expect((await post("activity", { metric: "plays", publicIds: [valid.publicId] })).status).toBe(400);
});

test("anonymous and authenticated completions atomically increment only aggregate plays for the public version", async () => {
  const { api, post } = application();
  const { chartId, publicId, versionId, difficulty } = await release();
  const [draft] = await db.insert(chartVersions).values({
    chartId, ordinal: 2, maidataMd5Base64, summary, casManifest: manifest,
  }).returning();
  await db.update(charts).set({ currentVersionId: draft.id }).where(eq(charts.id, chartId));
  expect((await post("play", { publicId, versionId: draft.id, difficulty })).status).toBe(404);

  const { id, authorization } = await login();
  expect(await okJson(await api.api.v1.me.$get(undefined, { headers: { authorization } }))).toMatchObject({ id });
  const responses = await Promise.all(Array.from({ length: 8 }, (_, i) =>
    post("play", { publicId, versionId, difficulty }, i % 2 ? { authorization } : undefined),
  ));
  for (const response of responses) {
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  }
  expect(await aggregates(chartId)).toEqual([{
    day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), plays: 8, views: 0, downloads: 0, likes: 0, favorites: 0,
  }]);
});

test("play reports cannot increment stale, unavailable or unplayable targets", async () => {
  const { post } = application();
  const visible = await release();
  const unpublished = await release({ published: false });
  const deleted = await release();
  await db.update(charts).set({ deletedAt: new Date() }).where(eq(charts.id, deleted.chartId));
  const unexported = await release();
  await db.update(charts).set({ publicationSequence: Number.MAX_SAFE_INTEGER }).where(eq(charts.id, unexported.chartId));
  const noAudio = await release({ summary: { ...summary, audio: null } });
  const noAsset = await release({ manifest: { ...manifest, preview: manifest.preview.filter(asset => asset.role !== "audio") } });
  const [replacement] = await db.insert(chartVersions).values({
    chartId: visible.chartId, ordinal: 2, maidataMd5Base64, summary, casManifest: manifest,
  }).returning();
  await db.update(chartPublications).set({ versionId: replacement.id }).where(eq(chartPublications.chartId, visible.chartId));
  for (const { publicId, versionId, difficulty } of [
    visible, unpublished, deleted, unexported, noAudio, noAsset,
    ...[2, 4, 5].map(difficulty => ({ ...visible, versionId: replacement.id, difficulty })),
  ]) {
    expect((await post("play", { publicId, versionId, difficulty })).status).toBe(404);
  }
  for (const { chartId } of [visible, unpublished, deleted, unexported, noAudio, noAsset]) {
    expect(await aggregates(chartId)).toEqual([]);
  }
});

test("play reports have an independent IP budget from batch activity", async () => {
  const { post } = application();
  const { chartId, publicId, versionId, difficulty } = await release();
  const report = { publicId, versionId, difficulty };
  const ip = "198.51.100.10";
  for (let i = 0; i < 30; i++) expect((await post("play", report, { ip })).status).toBe(204);
  expect((await post("play", report, { ip })).status).toBe(429);
  expect((await post("activity", { metric: "views", publicIds: [publicId] }, { ip })).status).toBe(204);
  expect((await post("play", report, { ip: "198.51.100.11" })).status).toBe(204);
  expect(await aggregates(chartId)).toMatchObject([{ plays: 31, views: 1 }]);
});

test("the typed leaderboard ranks public play totals inside the window without changing the download default", async () => {
  const { api } = application();
  const [high, low, old, withdrawn] = await Promise.all([release(), release(), release(), release()]);
  for (const [chart, age, plays, downloads] of [
    [high, 0, 3, 1], [high, 6, 2, 0], [low, 0, 2, 4], [old, 7, 20, 1], [withdrawn, 0, 30, 8],
  ] as const) {
    await db.execute(sql`
      insert into chart_daily_stats (day, chart_id, plays, downloads)
      values (${utcDay} - ${age}::int, ${chart.chartId}, ${plays}, ${downloads})
    `);
  }
  await db.delete(chartPublications).where(eq(chartPublications.chartId, withdrawn.chartId));
  const { publicId, versionId, difficulty } = high;
  const routes = api.api.v1.stats;
  const play = await routes.play.$post({ json: { publicId, versionId, difficulty } }, { headers: { origin: TEST_PUBLIC_ORIGIN } });
  expect(play.status).toBe(204);

  const read = async (query: LeaderboardFilters) => {
    const { items } = await okJson(await routes.leaderboard.$get({ query }));
    const subjects = new Set([high, low, old, withdrawn].map(row => row.publicId));
    return items.filter(item => subjects.has(item.publicId));
  };
  expect((await read({ days: "7", sort: "plays" })).map(item => [item.publicId, item.plays])).toEqual([[high.publicId, 6], [low.publicId, 2]]);
  expect((await read({ days: "all", sort: "plays" })).map(item => [item.publicId, item.plays])).toEqual([[old.publicId, 20], [high.publicId, 6], [low.publicId, 2]]);
  expect((await read({})).map(item => [item.publicId, item.downloads])).toEqual([[low.publicId, 4], [high.publicId, 1]]);
});

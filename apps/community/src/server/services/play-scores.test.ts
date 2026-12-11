import { beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ChartImportSummary } from "@/shared/charts";
import type { PlayRecord, PlayRecordInput, PlayScoreBoardDto, PlayScoreDeleteDto, PlayScoreHistoryDto, PlayScoreHistorySaveDto, PlayScoreSubmitDto } from "@/shared/play-scores";
import { playScoreRoutes } from "../api/play-scores";
import type { AppEnv } from "../app-env";
import type { CasChartManifest } from "../charts/cas-manifest";
import { chartPublications, chartPublicIds, charts, chartVersions, chatBlocks, user, userPublicIds } from "../db/schema";
import { StorageError } from "../storage/errors";
import { publicCasKey } from "../storage/public-cas";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";
import { exportTestUserIds } from "../testing/user-public-ids";

beforeAll(resetTestDatabase);
const maidataMd5Base64 = "AAAAAAAAAAAAAAAAAAAAAA==";
const title = "Published title";
const summary: ChartImportSummary = { title, artist: "", maidataMd5Base64, warnings: [], hasCover: false,
  audio: { mime: "audio/mpeg", size: 1 }, difficulties: [{ difficulty: 4, previewSupported: true, durationMs: 1000, noteCount: 7, level: "10" }] };
const asset = (role: "maidata" | "audio", mime: string, sha256: string) => ({ role, mime, sha256, size: 1, key: publicCasKey(sha256, mime) });
const maidata = asset("maidata", "text/plain", "a".repeat(64));
const manifest: CasChartManifest = { format: 1, sourceSize: 2, archiveSha256: "c".repeat(64),
  files: [{ ...maidata, path: "maidata.txt" }], preview: [maidata, asset("audio", "audio/mpeg", "b".repeat(64))] };

async function fixture(n = 2) {
  const { db } = testDbHandle();
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    const id = c.req.header("x-test-account");
    c.set("auth", id ? { user: { id } } as never : null);
    c.set("services", { db } as never);
    await next();
  });
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    if (error instanceof StorageError) return c.json({ code: error.code }, error.status as ContentfulStatusCode);
    throw error;
  });
  app.route("/api/v1/play-scores", playScoreRoutes);
  const users = Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), name: `Player ${i}` }));
  await db.insert(user).values(users.map(({ id, name }) => ({ id, name, email: `${id}@placeholder.invalid` })));
  await exportTestUserIds();
  const [chart] = await db.insert(charts).values({ title: "Private draft title", ownerId: users[0].id, publicationSequence: 1 }).returning();
  const [identity] = await db.insert(chartPublicIds).values({ chartId: chart.id }).returning();
  const [version] = await db.insert(chartVersions).values({ chartId: chart.id, ordinal: 1, summary, maidataMd5Base64, casManifest: manifest }).returning();
  const [draft] = await db.insert(chartVersions).values({ chartId: chart.id, ordinal: 2, summary, maidataMd5Base64, casManifest: manifest }).returning();
  await db.update(charts).set({ currentVersionId: draft.id }).where(eq(charts.id, chart.id));
  await db.insert(chartPublications).values({ chartId: chart.id, versionId: version.id, title, artist: "", publishedAt: new Date(), updatedAt: new Date() });
  const chartId = identity.publicId.toString(), versionId = version.id, difficulty = 4;
  const scope = { versionId, difficulty, ruleVersion: "b71c722" as const };
  const qs = `versionId=${versionId}&difficulty=${difficulty}&ruleVersion=b71c722`;
  const board = `/charts/${chartId}`;
  const record = (patch: Partial<PlayRecord> = {}): PlayRecord => ({ id: crypto.randomUUID(), chartId, ...scope,
    title: "Forged title", at: 1, achievement: 90.12345, clear: "CLEAR", dxScore: 3, dxMax: 6, combo: 1, notes: 2,
    counts: { critical: 1, perfect: 0, great: 0, good: 0, miss: 1 }, early: 1, late: 0, averageMs: -8, ...patch });
  const request = (path: string, method: string, account?: string, body?: unknown, actor: string | null | undefined = account) => app.request(`/api/v1/play-scores${path}`, {
    method, headers: { ...(account ? { "x-test-account": account } : {}), ...(actor ? { "x-astrodx-actor": actor } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const save = (id: string, value: PlayRecordInput) => request("/history", "POST", id, value);
  const publish = (id: string, runId: string) => request(board, "POST", id, { ...scope, runId });
  const get = (id?: string) => request(`${board}?${qs}`, "GET", id);
  return { db, users, chart, draft, record, chartId, versionId, qs, board, request, save, publish, get };
}

async function json<T = unknown>(response: Response): Promise<T> {
  if (response.status !== 200) throw new Error(`${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}

test("history uses server metadata, isolates accounts and retries, and starts private", async () => {
  const f = await fixture();
  const [a, b] = f.users;
  const input = f.record();
  expect((await f.request("/history", "GET")).status).toBe(401);
  expect((await f.request("/history", "POST", a.id, input, null)).status).toBe(403);
  expect((await f.request("/history", "POST", a.id, input, b.id)).status).toBe(403);
  expect((await f.request("/history", "GET", a.id, undefined, b.id)).status).toBe(403);
  expect((await f.request("/history?difficulty=4&difficulty=4", "GET", a.id)).status).toBe(400);
  const [saved, retry] = await Promise.all([f.save(a.id, input), f.save(a.id, input)])
    .then(responses => Promise.all(responses.map(response => json<PlayScoreHistorySaveDto>(response))));
  expect(retry).toEqual(saved);
  expect(saved.record).toMatchObject({ id: input.id, chartId: input.chartId, title, achievement: 90.1235 });
  expect(saved.record.at).toBeGreaterThan(1);
  expect(saved.record.ruleVersion).toBe("b71c722");
  const currentInput = f.record({ ruleVersion: "c2ed50a" });
  const currentSaved = await json<PlayScoreHistorySaveDto>(await f.save(a.id, currentInput));
  expect(currentSaved.record.ruleVersion).toBe("c2ed50a");
  expect(await json<PlayScoreHistorySaveDto>(await f.save(a.id, { ...currentInput, ruleVersion: undefined }))).toEqual(currentSaved);
  expect((await f.save(a.id, { ...currentInput, ruleVersion: "b71c722" })).status).toBe(409);
  const allRules = await json<PlayScoreHistoryDto>(await f.request(`/history?chartId=${f.chartId}&versionId=${f.versionId}&difficulty=4`, "GET", a.id));
  expect(allRules.items.map(run => run.ruleVersion)).toEqual(expect.arrayContaining(["b71c722", "c2ed50a"]));
  const currentHistory = await json<PlayScoreHistoryDto>(await f.request(`/history?chartId=${f.chartId}&versionId=${f.versionId}&difficulty=4&ruleVersion=c2ed50a`, "GET", a.id));
  expect(currentHistory.items.every(run => run.ruleVersion === "c2ed50a")).toBe(true);
  const currentPublished = await json<PlayScoreSubmitDto>(await f.request(f.board, "POST", a.id,
    { versionId: f.versionId, difficulty: 4, ruleVersion: "c2ed50a", runId: currentInput.id }));
  expect(currentPublished.own).toMatchObject({ achievement: currentSaved.record.achievement });
  const currentBoard = await json<PlayScoreBoardDto>(await f.request(`${f.board}?versionId=${f.versionId}&difficulty=4&ruleVersion=c2ed50a`, "GET", a.id));
  expect(currentBoard.ruleVersion).toBe("c2ed50a");
  expect(currentBoard.items).toHaveLength(1);
  expect((await json<PlayScoreBoardDto>(await f.get(a.id))).own).toBeNull();
  expect(await json<PlayScoreHistorySaveDto>(await f.save(a.id, { ...input, achievement: 99 }))).toEqual(saved);
  expect(await json<PlayScoreHistoryDto>(await f.request("/history", "GET", b.id))).toEqual({ items: [], best: null });
  expect(await json<PlayScoreDeleteDto>(await f.request(`/history/${input.id}`, "DELETE", b.id))).toEqual({ removed: false });
  expect((await f.publish(b.id, input.id)).status).toBe(404);
  expect((await f.save(a.id, { ...input, versionId: f.draft.id })).status).toBe(409);
  expect((await f.save(a.id, f.record({ versionId: f.draft.id }))).status).toBe(404);
  expect((await f.save(a.id, f.record({ difficulty: 5 }))).status).toBe(404);
  expect((await json<PlayScoreBoardDto>(await f.get())).items).toEqual([]);
  expect((await f.get()).headers.get("cache-control")).toBe("private, no-store");
  const published = await json<PlayScoreSubmitDto>(await f.publish(a.id, input.id));
  expect(published.improved).toBe(true);
  expect(published.own).toEqual({ player: { name: a.name, publicId: expect.any(String) }, achievement: 90.1235,
    dxScore: 3, dxMax: 6, combo: 1, notes: 2, submittedAt: expect.any(String) });
  expect((await json<PlayScoreBoardDto>(await f.get(a.id))).own).toEqual(published.own);
  expect((await json<PlayScoreBoardDto>(await f.request(`${f.board}?${f.qs}`, "GET", a.id, undefined, null))).own).toBeNull();
  expect((await json<PlayScoreBoardDto>(await f.get())).own).toBeNull();
  expect(await json<PlayScoreDeleteDto>(await f.request(`${f.board}?${f.qs}`, "DELETE", b.id))).toEqual({ removed: false });
  expect(await json<PlayScoreDeleteDto>(await f.request(`/history/${input.id}`, "DELETE", a.id))).toEqual({ removed: true });
  expect((await json<PlayScoreBoardDto>(await f.get())).items).toEqual([]);
});

test("history exact PB is independent of the most recent 200", async () => {
  const f = await fixture();
  const a = f.users[0].id;
  const input = f.record({ achievement: 100 });
  await json(await f.save(a, input));
  await f.db.execute(sql`insert into play_score_runs
    (user_id, id, chart_public_id, version_id, difficulty, title, achievement_scaled, dx_score, dx_max, combo, notes, clear, counts, early, late)
    select user_id, uuidv7(), chart_public_id, version_id, difficulty, title, 800000, dx_score, dx_max, combo, notes, clear, counts, early, late
    from play_score_runs cross join generate_series(1, 201) where user_id = ${a} and id = ${input.id}`);
  const history = await json<PlayScoreHistoryDto>(await f.request(`/history?chartId=${f.chartId}&${f.qs}`, "GET", a));
  expect(history.items).toHaveLength(200);
  expect(history.items.some(r => r.id === input.id)).toBe(false);
  expect(history.best?.id).toBe(input.id);
  expect((await json<PlayScoreHistoryDto>(await f.request("/history?chartId=999999999", "GET", a))).items).toEqual([]);
});

test("a private run can be saved before identity export, and public withdrawal preserves history", async () => {
  const f = await fixture();
  const a = f.users[0].id;
  const unexported = crypto.randomUUID();
  await f.db.insert(user).values({ id: unexported, name: "Unexported", email: `${unexported}@placeholder.invalid` });
  const first = f.record();
  await json(await f.save(unexported, first));
  expect((await f.publish(unexported, first.id)).status).toBe(404);
  await exportTestUserIds();
  expect((await json<PlayScoreBoardDto>(await f.get())).items).toEqual([]);
  await json(await f.save(a, first));
  await json(await f.publish(a, first.id));
  const betterDx = f.record({ combo: 2, dxScore: 4, counts: { critical: 1, perfect: 0, great: 1, good: 0, miss: 0 } });
  await json(await f.save(a, betterDx));
  const better = await json<PlayScoreSubmitDto>(await f.publish(a, betterDx.id));
  expect(better.improved).toBe(true);
  expect(better.own.dxScore).toBe(4);
  expect(await json<PlayScoreDeleteDto>(await f.request(`${f.board}?${f.qs}`, "DELETE", a))).toEqual({ removed: true });
  expect(await json<PlayScoreDeleteDto>(await f.request(`${f.board}?${f.qs}`, "DELETE", a))).toEqual({ removed: false });
  expect((await json<PlayScoreHistoryDto>(await f.request(`/history?chartId=${f.chartId}&${f.qs}`, "GET", a))).best?.id).toBe(betterDx.id);
  await f.db.delete(charts).where(eq(charts.id, f.chart.id));
  expect((await json<PlayScoreHistoryDto>(await f.request("/history", "GET", a))).items).toEqual([]);
});

test("public ranking is bounded, keeps first ties and gates visibility before listing", async () => {
  const f = await fixture(27);
  const actor = f.users[0];
  for (const [i, player] of f.users.entries()) {
    const run = f.record({ achievement: i === 0 ? 80 : 95 });
    await json(await f.save(player.id, run));
    await json(await f.publish(player.id, run.id));
  }
  const initial = await json<PlayScoreBoardDto>(await f.get(actor.id));
  expect(initial.items).toHaveLength(25);
  expect(initial.own?.player.name).toBe(actor.name);
  expect(initial.items[0].player.name).toBe(f.users[1].name);
  const previous = initial.items[0];
  const same = f.record({ achievement: 95 });
  await json(await f.save(f.users[1].id, same));
  expect(await json<PlayScoreSubmitDto>(await f.publish(f.users[1].id, same.id))).toEqual({ improved: false, own: previous });
  const improve = f.record({ achievement: 96 });
  const modest = f.record({ achievement: 95.5 });
  await json(await f.save(f.users[1].id, improve));
  await json(await f.save(f.users[1].id, modest));
  await Promise.all([f.publish(f.users[1].id, improve.id), f.publish(f.users[1].id, modest.id)]).then(rs => Promise.all(rs.map(r => json(r))));
  expect((await json<PlayScoreBoardDto>(await f.get())).items[0].achievement).toBe(96);
  await f.db.insert(chatBlocks).values({ blockerId: actor.id, blockedId: f.users[1].id, journalSequence: 1 });
  await f.db.update(userPublicIds).set({ journalSequence: Number.MAX_SAFE_INTEGER }).where(eq(userPublicIds.userId, f.users[2].id));
  const now = new Date();
  await f.db.update(user).set({ status: "pending_deletion", deletionRequestedAt: now, deletionPurgeAt: new Date(now.getTime() + 60_000), deletionDeleteContent: true }).where(eq(user.id, f.users[3].id));
  await f.db.delete(user).where(eq(user.id, f.users[4].id));
  const visible = await json<PlayScoreBoardDto>(await f.get(actor.id));
  expect(visible.items.map(r => r.player.name)).not.toContain(f.users[1].name);
  expect(visible.items.map(r => r.player.name)).not.toContain(f.users[2].name);
  expect(visible.items.map(r => r.player.name)).not.toContain(f.users[3].name);
  expect(visible.items.map(r => r.player.name)).not.toContain(f.users[4].name);
  expect((await json<PlayScoreBoardDto>(await f.get())).items[0].player.name).toBe(f.users[1].name);
  await f.db.update(chartPublications).set({ versionId: f.draft.id }).where(eq(chartPublications.chartId, f.chart.id));
  expect((await f.get()).status).toBe(404);
  await f.db.delete(chartPublications).where(eq(chartPublications.chartId, f.chart.id));
  expect((await f.get()).status).toBe(404);
  expect((await json<PlayScoreHistoryDto>(await f.request(`/history?chartId=${f.chartId}&${f.qs}`, "GET", actor.id))).best?.title).toBe(title);
});

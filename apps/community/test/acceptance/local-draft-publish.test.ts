import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { zipSync } from "fflate";
import { exportJournal, initializeJournal } from "../../ops/backup/journal";
import { createApp } from "../../src/server/app";
import { charts, chartVersions, files, uploadSessions } from "../../src/server/db/schema";
import { DEFAULT_CHART_QUOTA_BYTES } from "../../src/shared/charts";
import type { ObjectDriver, StorageContext } from "../../src/server/storage/contracts";
import { ObjectMissingError } from "../../src/server/storage/errors";
import { publicCasKey, type PublicCasObject, type PublicCasStore, publicCasUrl } from "../../src/server/storage/public-cas";
import { testAppDeps, TEST_PUBLIC_ORIGIN } from "../../src/server/testing/app-deps";
import { currentUserId, googleProfile, signInWithGoogle } from "../../src/server/testing/auth";
import { Browser } from "../../src/server/testing/auth-browser";
import { testDatabaseUrl } from "../../src/server/testing/services";
import { resetTestDatabase } from "../../src/server/testing/test-db";
import { storageFixtureConfig } from "../storage/fixture";
import { officialChartFixture } from "../storage/official-chart-fixture";

function inMemoryCas() {
  const objects = new Map<string, PublicCasObject & { bytes: ArrayBuffer }>();
  const store: PublicCasStore = {
    async put({ body, sha256, mime }) {
      const key = publicCasKey(sha256, mime);
      const bytes = await body.arrayBuffer();
      expect(createHash("sha256").update(Buffer.from(bytes)).digest("hex")).toBe(sha256);
      const object = { key, url: publicCasUrl(key), sha256, size: body.size, mime, bytes };
      objects.set(key, object);
      return object;
    },
    async head({ key }) { return objects.get(key) ?? null; },
    async get({ key, range }) {
      const object = objects.get(key);
      if (!object) throw new ObjectMissingError();
      const bytes = range ? object.bytes.slice(range.start, range.end + 1) : object.bytes;
      return { ...object, size: bytes.byteLength, body: new Blob([bytes]).stream() };
    },
    async remove({ key }) { objects.delete(key); },
  };
  return { store, objects };
}

const unexpectedLegacyIo = async (): Promise<never> => { throw Error("Unexpected legacy object storage call"); };
const noLegacyStorage: ObjectDriver = {
  put: unexpectedLegacyIo, get: unexpectedLegacyIo, head: unexpectedLegacyIo, delete: unexpectedLegacyIo,
  list: unexpectedLegacyIo, copy: unexpectedLegacyIo, ready: unexpectedLegacyIo,
};

function makeArchive(title: string) {
  const content = new Uint8Array(zipSync({
    "Nested/maidata.txt": new TextEncoder().encode(`&title=${title}\n&inote_4=(120){4}1,2,E\n`),
    "Nested/notes.bin": new Uint8Array(80 * 1024).fill(7),
  }, { level: 0 }));
  return new File([content], "chart.adx");
}

test("explicit multipart publication creates one CAS chart, replays it, replaces its current edition and never creates an uploaded draft", async () => {
  if (!process.env.TEST_DATABASE_URL) throw Error("Use a dedicated disposable TEST_DATABASE_URL ending in _test");
  await resetTestDatabase();
  const { deps } = testAppDeps();
  const directory = await mkdtemp(join(tmpdir(), "adxc-draft-api-"));
  try {
    const keyFile = join(directory, "key");
    await writeFile(keyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
    const journal = { directory: join(directory, "journal"), keyFile, databaseUrl: testDatabaseUrl() };
    await initializeJournal(journal);
    const { store, objects } = inMemoryCas();
    const storage: StorageContext = {
      db: deps.services.db, config: await storageFixtureConfig(), driver: noLegacyStorage, publicCas: store,
      boss: deps.services.boss, log: deps.log, exportChartJournal: async () => { await exportJournal(journal); },
    };
    const app = createApp({ ...deps, services: { ...deps.services, storage, publicCas: store } });
    const browser = new Browser(app);
    const anonymous = new Browser(app);
    await signInWithGoogle(browser, googleProfile());
    const ownerId = await currentUserId(browser);
    const archive = makeArchive("Fixture I");
    const input = { draftId: crypto.randomUUID(), title: "Fixture I", artist: "Isolated author" };
    async function post(options: { file?: File; details?: object; actor?: string; origin?: string; fetchSite?: string } = {}) {
      const body = new FormData();
      body.append("archive", options.file ?? archive);
      body.append("input", JSON.stringify(options.details ?? input));
      const request = new Request(`${TEST_PUBLIC_ORIGIN}/api/v1/me/charts/publish`, {
        method: "POST", body,
        headers: { cookie: browser.cookieHeader(), origin: options.origin ?? TEST_PUBLIC_ORIGIN, "X-AstroDX-Actor": options.actor ?? ownerId, "Sec-Fetch-Site": options.fetchSite ?? "same-origin" },
      });
      const encoded = await request.arrayBuffer();
      request.headers.set("content-length", String(encoded.byteLength));
      return app.request(new Request(request.url, { method: request.method, headers: request.headers, body: encoded }));
    }
    expect((await post({ actor: "other-user" })).status).toBe(403);
    expect((await post({ origin: "https://foreign.example.test" })).status).toBe(403);
    expect((await post({ fetchSite: "cross-site" })).status).toBe(403);
    const officialMaidata = await officialChartFixture();
    const official = new File([new Uint8Array(zipSync({ "maidata.txt": officialMaidata }))], "renamed.zip");
    const rejected = await post({ file: official });
    expect(rejected.status).toBe(422);
    expect(await rejected.json()).toMatchObject({ error: { code: "CHART_OFFICIAL_NOTATION" } });
    expect(objects.size).toBe(0);
    expect(await storage.db.select().from(charts).where(eq(charts.ownerId, ownerId))).toHaveLength(0);
    await storage.db.execute(sql`insert into chart_upload_quotas (user_id, quota_bytes) values (${ownerId}, ${archive.size - 1})`);
    const declined = await post();
    expect(declined.status).toBe(409);
    expect(await declined.json()).toMatchObject({ error: { code: "QUOTA_EXCEEDED" } });
    expect(objects.size).toBe(0);
    await storage.db.execute(sql`delete from chart_upload_quotas where user_id = ${ownerId}`);
    const created = await post();
    expect(created.status).toBe(201);
    const first = await created.json() as { id: string; publicId: string; revision: number };
    expect(first.publicId).toMatch(/^[1-9][0-9]*$/u);
    expect(await (await post()).json()).toEqual(first);
    expect((await post({ details: { ...input, title: "Changed replay" } })).status).toBe(409);
    expect(await storage.db.select().from(charts).where(eq(charts.ownerId, ownerId))).toHaveLength(1);
    expect(await storage.db.select().from(uploadSessions).where(eq(uploadSessions.ownerId, ownerId))).toHaveLength(0);
    expect(await storage.db.select().from(files).where(eq(files.ownerId, ownerId))).toHaveLength(0);
    const initialWorkbench = await browser.request("GET", "/api/v1/me/charts/workbench");
    expect(initialWorkbench.status).toBe(200);
    expect(initialWorkbench.json.usage).toEqual({ usedBytes: archive.size, reservedBytes: 0, quotaBytes: DEFAULT_CHART_QUOTA_BYTES });
    let detail = await browser.request("GET", `/api/v1/me/charts/${first.id}`);
    expect(detail.status).toBe(200);
    const publicDetail = await anonymous.request("GET", `/api/v1/charts/${first.publicId}`);
    expect(publicDetail.status).toBe(200);
    const originalVersionId = detail.json.currentVersionId;
    const replacement = { ...input, draftId: crypto.randomUUID(), title: "Fixture II", chartId: first.id, expectedRevision: first.revision };
    const oldRevision = await post({ details: { ...replacement, expectedRevision: first.revision + 1 }, file: makeArchive("Fixture II") });
    expect(oldRevision.status).toBe(409);
    const updated = await post({ details: replacement, file: makeArchive("Fixture II") });
    expect(updated.status).toBe(201);
    expect(await updated.json()).toEqual({ id: first.id, publicId: first.publicId, revision: first.revision + 1 });
    detail = await browser.request("GET", `/api/v1/me/charts/${first.id}`);
    expect(detail.status).toBe(200);
    expect(detail.json.versions).toHaveLength(1);
    expect(detail.json.currentVersionId).not.toBe(originalVersionId);
    const nextPublic = await anonymous.request("GET", `/api/v1/charts/${first.publicId}`);
    expect(nextPublic.status).toBe(200);
    expect(nextPublic.json).toMatchObject({ title: "Fixture II", versionId: detail.json.currentVersionId });
    const plan = await anonymous.request("POST", "/api/v1/download-plans", { body: { publicIds: [first.publicId] } });
    expect(plan.status).toBe(200);
    expect(JSON.stringify(plan.json)).toContain("Nested/maidata.txt");
    expect([...objects.keys()].every(key => !/\.(zip|adx)$/u.test(key))).toBe(true);
    const [template] = await storage.db.select().from(chartVersions).where(eq(chartVersions.id, detail.json.currentVersionId));
    const additional = await storage.db.insert(charts).values(Array.from({ length: 50 }, (_, index) => ({
      ownerId, title: `Pagination fixture ${index}`,
    }))).returning({ id: charts.id });
    await storage.db.insert(chartVersions).values(additional.map(({ id }) => ({
      chartId: id, ordinal: 1, summary: template.summary, maidataMd5Base64: template.maidataMd5Base64,
      casManifest: template.casManifest,
    })));
    await storage.db.execute(sql`update charts c set current_version_id = v.id from chart_versions v
      where v.chart_id = c.id and c.owner_id = ${ownerId} and c.current_version_id is null`);
    const extra = await post({ details: { ...input, draftId: crypto.randomUUID(), title: "Over fifty" } });
    expect(extra.status).toBe(201);
    const seen = new Set<string>();
    let cursor = "";
    for (const size of [20, 20, 12]) {
      const path = `/api/v1/me/charts/workbench${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`;
      const page = await browser.request("GET", path);
      expect(page.status).toBe(200);
      expect(page.json.counts.total).toBe(52);
      expect(page.json.items).toHaveLength(size);
      for (const item of page.json.items) seen.add(item.id);
      cursor = page.json.nextCursor;
    }
    expect(seen.size).toBe(52);
    expect(cursor).toBeNull();

    const [storedDraft] = await storage.db.select().from(chartVersions).where(eq(chartVersions.chartId, additional[0].id));
    const manifest = storedDraft.casManifest!;
    const digest = createHash("sha256").update(officialMaidata).digest("hex");
    const { key, size, sha256, mime } = await store.put({ body: new Blob([officialMaidata]), sha256: digest, mime: "text/plain; charset=utf-8" });
    await storage.db.update(chartVersions).set({ casManifest: {
      ...manifest,
      files: manifest.files.map(file => file.path.endsWith("/maidata.txt") ? { ...file, key, size, sha256 } : file),
      preview: manifest.preview.map(asset => asset.role === "maidata" ? { ...asset, key, size, sha256, mime } : asset),
    } }).where(eq(chartVersions.id, storedDraft.id));
    const existing = await browser.request("PUT", `/api/v1/me/charts/${additional[0].id}/publication`, { body: {
      expectedRevision: 1, versionId: storedDraft.id, confirmOriginalArchive: true,
    } });
    expect(existing.status).toBe(422);
    expect(existing.json).toMatchObject({ error: { code: "CHART_OFFICIAL_NOTATION" } });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30000);

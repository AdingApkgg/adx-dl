import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { exportJournal, initializeJournal } from "../../ops/backup/journal";
import { shortId } from "../../src/server/auth/short-id";
import { completeDirectChart, prepareDirectChart } from "../../src/server/charts/direct-publish";
import { looseChartSourceMime, selectLooseChartAssets } from "../../src/server/charts/package-validation";
import { charts, chartVersions, files, uploadSessions, user } from "../../src/server/db/schema";
import type { VerifiedChartStaging } from "../../src/server/storage/chart-direct-objects";
import type { ObjectDriver, StorageContext } from "../../src/server/storage/contracts";
import { ObjectMissingError, StorageError } from "../../src/server/storage/errors";
import { publicCasKey, type PublicCasObject, type PublicCasStore, publicCasUrl } from "../../src/server/storage/public-cas";
import { testAppDeps } from "../../src/server/testing/app-deps";
import { createApp } from "../../src/server/app";
import { Browser } from "../../src/server/testing/auth-browser";
import { currentUserId, googleProfile, signInWithGoogle } from "../../src/server/testing/auth";
import { acquireStorageMaintenance, createStorageIOTracker, releaseStorageMaintenance, withStorageSnapshot } from "../../src/server/storage/maintenance";
import { testDatabaseUrl } from "../../src/server/testing/services";
import { resetTestDatabase } from "../../src/server/testing/test-db";
import { storageFixtureConfig } from "../storage/fixture";
import { officialChartFixture } from "../storage/official-chart-fixture";

function sha256(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

const unexpectedIo = async (): Promise<never> => { throw Error("Unexpected server upload or legacy storage call"); };
const noLegacyStorage: ObjectDriver = {
  put: unexpectedIo, get: unexpectedIo, head: unexpectedIo, delete: unexpectedIo,
  list: unexpectedIo, copy: unexpectedIo, ready: unexpectedIo,
};

function memoryB2({ allowGeneratedCover = false } = {}) {
  const origin = "https://s3.test.backblaze.invalid";
  const canonical = new Map<string, PublicCasObject & { bytes: Uint8Array<ArrayBuffer> }>();
  const latest = new Map<string, VerifiedChartStaging>();
  const versions = new Map<string, Uint8Array<ArrayBuffer>>();
  const verified = new Map<string, string>();
  const promoted: Array<{ key: string; mime: string; sourcePath: string; source: VerifiedChartStaging }> = [];
  const generatedCovers: PublicCasObject[] = [];
  const byteReads: Array<{ key: string; length: number }> = [];
  const signed = new Map<string, { key: string; sha256: string; size: number }>();

  const store: PublicCasStore = {
    async put({ body, sha256: digest, mime }) {
      if (!allowGeneratedCover) return unexpectedIo();
      expect(mime).toBe("image/jpeg");
      const bytes = new Uint8Array(await body.arrayBuffer());
      expect(sha256(bytes)).toBe(digest);
      const key = publicCasKey(digest, mime);
      const object = { key, bytes, size: bytes.byteLength, sha256: digest, mime, url: publicCasUrl(key) };
      generatedCovers.push(object);
      canonical.set(key, object);
      return object;
    },
    async head({ key }) { return canonical.get(key) ?? null; },
    async get({ key, range }) {
      const object = canonical.get(key);
      if (!object) throw new ObjectMissingError();
      const bytes = range ? object.bytes.slice(range.start, range.end + 1) : object.bytes;
      byteReads.push({ key, length: bytes.byteLength });
      return { ...object, size: bytes.byteLength, body: new Blob([bytes]).stream() };
    },
    async remove({ key }) { canonical.delete(key); },
    direct: {
      origin,
      async signPut(object, expiresIn) {
        expect(expiresIn).toBeGreaterThan(0);
        expect(expiresIn).toBeLessThanOrEqual(900);
        const url = `${origin}/adxc-files/${object.key}`;
        signed.set(url, object);
        return { url, headers: {} };
      },
      async verify(object) {
        const staged = latest.get(object.key);
        if (!staged) return null;
        if (staged.sha256 !== object.sha256 || staged.size !== object.size) throw new StorageError(409, "HASH_MISMATCH");
        verified.set(object.key, staged.versionId);
        return staged;
      },
      async read(staged, { start, end }) {
        const bytes = versions.get(staged.versionId);
        if (!bytes) throw new ObjectMissingError();
        byteReads.push({ key: staged.key, length: end - start + 1 });
        return bytes.slice(start, end + 1);
      },
      async claim() {},
      copy: unexpectedIo,
      async promote(source, { key, mime, sourcePath }: { key: string; mime: string; sourcePath?: string }) {
        expect(source.versionId).toBe(verified.get(source.key)!);
        const bytes = versions.get(source.versionId);
        if (!bytes) throw new ObjectMissingError();
        expect(sha256(bytes)).toBe(source.sha256);
        if (!sourcePath) throw Error("Original promotion must include sourcePath");
        const object = { key, bytes, size: bytes.byteLength, sha256: source.sha256, mime, url: publicCasUrl(key) };
        promoted.push({ key, mime, sourcePath, source });
        canonical.set(key, object);
        return object;
      },
      async remove(staged) {
        if (latest.get(staged.key)?.versionId === staged.versionId) latest.delete(staged.key);
        versions.delete(staged.versionId);
      },
    },
  };

  function browserPut(url: string, bytes: Uint8Array<ArrayBuffer>) {
    const grant = signed.get(url);
    if (!grant) throw Error("No grant for browser PUT");
    const staged = { key: grant.key, size: bytes.byteLength, sha256: sha256(bytes), versionId: crypto.randomUUID() };
    versions.set(staged.versionId, bytes);
    latest.set(staged.key, staged);
    return staged;
  }

  return { store, canonical, signed, promoted, generatedCovers, byteReads, browserPut };
}

test("direct source MIME follows every original suffix, not only preview roles", () => {
  const files = [
    { path: "maidata.txt", size: 1, mime: "text/plain" },
    { path: "track.FLAC", size: 1, mime: "audio/flac" },
    { path: "bg.PNG", size: 1, mime: "image/png" },
    { path: "originalcover.JPEG", size: 1, mime: "image/jpeg" },
    { path: "readme.txt", size: 1, mime: "text/plain" },
    { path: "metadata.JSON", size: 1, mime: "application/json" },
    { path: "settings.ini", size: 1, mime: "application/octet-stream" },
  ];
  const assets = selectLooseChartAssets(files);
  for (const file of files) expect(looseChartSourceMime(file, assets).split(";")[0]).toBe(file.mime);
});

test("backup pauses direct planning and finalization without losing staged files or creating a second edition", async () => {
  await resetTestDatabase();
  const { deps } = testAppDeps();
  const db = deps.services.db;
  const directory = await mkdtemp(join(tmpdir(), "adxc-backup-publish-"));
  try {
    const keyFile = join(directory, "key");
    await writeFile(keyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
    const journal = { directory: join(directory, "journal"), keyFile, databaseUrl: testDatabaseUrl() };
    await db.execute(sql`update storage_journal_progress set exported_sequence=0,chain_hash=null,exported_at=null where id='global'`);
    await initializeJournal(journal);
    const tracker = createStorageIOTracker();
    const b2 = memoryB2();
    const flush = async () => { await exportJournal(journal); };
    let exporter = flush;
    const storage: StorageContext = {
      db, config: await storageFixtureConfig(), driver: noLegacyStorage, publicCas: b2.store,
      lifecycle: { signal: new AbortController().signal, run: tracker.run },
      boss: deps.services.boss, log: deps.log, exportChartJournal: () => exporter(),
    };
    const browser = new Browser(createApp({ ...deps, services: { ...deps.services, storage, publicCas: b2.store } }));
    await signInWithGoogle(browser, googleProfile());
    const actor = await currentUserId(browser);
    const post = (action: string, body: object, owner = actor) => browser.request("POST", "/api/v1/me/charts/publish/" + action, {
      headers: { "X-AstroDX-Actor": owner, "Sec-Fetch-Site": "same-origin" }, body,
    });
    const bytes = new TextEncoder().encode("&title=Backup fixture\n&inote_4=(120){4}1,2,E\n");
    const input = {
      input: { draftId: crypto.randomUUID(), title: "Backup fixture" }, archiveSha256: sha256("backup fixture"),
      files: [{ path: "maidata.txt", sha256: sha256(bytes), size: bytes.length }],
    };
    async function waiting(action: string, payload: object) {
      const response = await post(action, payload);
      expect(response.status).toBe(202);
      expect(response.json).toEqual({ mode: "waiting", reason: "STORAGE_MAINTENANCE" });
      expect(response.headers.get("retry-after")).toBe("3");
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(tracker.status().active).toBe(0);
    }
    const lease = await acquireStorageMaintenance(db);
    try {
      expect((await post("prepare", input, "wrong")).status).toBe(403);
      expect((await post("prepare", {})).status).toBe(400);
      // The database closes admission before the role's next heartbeat.
      await waiting("prepare", input);
      expect(b2.signed.size).toBe(0);
    } finally {
      await releaseStorageMaintenance(db, lease);
    }
    const plan = await post("prepare", input);
    expect(plan.status).toBe(200);
    expect(plan.json.uploads).toHaveLength(1);
    b2.browserPut(plan.json.uploads[0].url, bytes);
    const complete = { sessionId: plan.json.sessionId };
    const next = await acquireStorageMaintenance(db);
    try {
      await tracker.pauseAndDrain(AbortSignal.timeout(1000));
      await withStorageSnapshot(journal.databaseUrl, next, async client => {
        await waiting("complete", complete);
        await waiting("prepare", input);
        expect((await client.query("select count(*)::int as n from charts where owner_id=$1", [actor])).rows[0].n).toBe(0);
        expect(b2.promoted).toHaveLength(0);
      });
    } finally {
      await releaseStorageMaintenance(db, next);
      tracker.resume();
    }
    // A commit can beat the lease while the journal worker loses the race.
    // Yield the in-flight request so the backup can drain and export the fact.
    let overlap: Awaited<ReturnType<typeof acquireStorageMaintenance>> | undefined;
    exporter = async () => { overlap = await acquireStorageMaintenance(db); };
    try {
      await waiting("complete", complete);
      expect(overlap).toBeDefined();
      expect(b2.promoted).toHaveLength(1);
      await tracker.pauseAndDrain(AbortSignal.timeout(1000));
      await flush();
    } finally {
      exporter = flush;
      if (overlap) await releaseStorageMaintenance(db, overlap);
      tracker.resume();
    }
    const done = await post("complete", complete);
    expect(done.status).toBe(201);
    expect((await post("prepare", input)).json).toEqual({ mode: "published", result: done.json });
    expect(b2.promoted).toHaveLength(1);
    expect(await db.select().from(chartVersions).where(eq(chartVersions.chartId, done.json.id))).toHaveLength(1);
    const [version] = await db.select().from(chartVersions).where(eq(chartVersions.chartId, done.json.id));
    const publishSaved = () => browser.request("PUT", "/api/v1/me/charts/" + done.json.id + "/publication", {
      body: { expectedRevision: done.json.revision, versionId: version.id, confirmOriginalArchive: true },
    });
    const paused = await acquireStorageMaintenance(db);
    try {
      const deferred = await publishSaved();
      expect(deferred.status).toBe(202);
      expect(deferred.json).toEqual({ mode: "waiting", reason: "STORAGE_MAINTENANCE" });
    } finally {
      await releaseStorageMaintenance(db, paused);
    }
    expect((await publishSaved()).status).toBe(200);
    expect((await post("complete", { sessionId: crypto.randomUUID() })).status).toBe(409);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("direct publication uploads only missing loose CAS objects and replays without duplicate writes", async () => {
  if (!process.env.TEST_DATABASE_URL) throw Error("Use a dedicated disposable TEST_DATABASE_URL ending in _test");
  await resetTestDatabase();
  const { deps } = testAppDeps();
  const directory = await mkdtemp(join(tmpdir(), "adxc-direct-publish-test-"));
  try {
    const keyFile = join(directory, "key");
    await writeFile(keyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
    const journal = { directory: join(directory, "journal"), keyFile, databaseUrl: testDatabaseUrl() };
    await deps.services.db.execute(sql`update storage_journal_progress set exported_sequence=0,chain_hash=null,exported_at=null where id='global'`);
    await initializeJournal(journal);
    const b2 = memoryB2();
    const ctx: StorageContext = {
      db: deps.services.db, config: await storageFixtureConfig(), driver: noLegacyStorage, publicCas: b2.store,
      boss: deps.services.boss, log: deps.log, exportChartJournal: async () => { await exportJournal(journal); },
    };
    const ownerId = shortId();
    await ctx.db.insert(user).values({ id: ownerId, name: "Direct test", email: `${ownerId}@placeholder.invalid` });

    const official = await officialChartFixture();
    const blocked = await prepareDirectChart(ctx, ownerId, {
      input: { draftId: crypto.randomUUID(), title: "Renamed official chart" },
      archiveSha256: sha256("another browser snapshot"),
      files: [{ path: "maidata.txt", size: official.byteLength, sha256: sha256(official) }],
    });
    if (blocked.mode !== "direct") throw Error("Expected a new direct upload");
    const [signed] = blocked.uploads;
    const stagedOfficial = b2.browserPut(signed.url, official);
    await expect(completeDirectChart(ctx, ownerId, blocked.sessionId)).rejects.toMatchObject({ status: 422, code: "CHART_OFFICIAL_NOTATION" });
    expect(b2.promoted).toHaveLength(0);
    expect(b2.canonical.size).toBe(0);
    expect(await b2.store.direct!.verify(stagedOfficial)).toBeNull();
    expect(await ctx.db.select().from(charts).where(eq(charts.ownerId, ownerId))).toHaveLength(0);

    const track = new Uint8Array(2 * 1024 * 1024);
    track.set([0xff, 0xfb, 0x90, 0x44]);
    const score = new TextEncoder().encode("&title=Direct fixture\n&inote_4=(120){4}1,2,E\n");
    const notes = new TextEncoder().encode("fixture notes");
    const contents = {
      "Fixture/maidata.txt": score,
      "Fixture/track.mp3": track,
      "Fixture/notes.bin": notes,
      "Fixture/notes-copy.bin": notes,
      "Fixture/empty.bin": new Uint8Array(),
    };
    const bytes = new Map(Object.values(contents).map(file => [sha256(file), file] as const));
    const request = {
      input: { draftId: crypto.randomUUID(), title: "Direct fixture" },
      archiveSha256: sha256("browser ZIP snapshot"),
      files: Object.entries(contents).map(([path, file]) => ({ path, size: file.byteLength, sha256: sha256(file) })),
    };
    const usedBytes = request.files.reduce((total, file) => total + file.size, 0);
    const signaturesBeforeQuotaCheck = b2.signed.size;

    await ctx.db.execute(sql`insert into chart_upload_quotas (user_id, quota_bytes) values (${ownerId}, ${usedBytes - 1})`);
    await expect(prepareDirectChart(ctx, ownerId, request)).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect(b2.signed.size).toBe(signaturesBeforeQuotaCheck);
    await ctx.db.execute(sql`delete from chart_upload_quotas where user_id=${ownerId}`);

    const prepared = await prepareDirectChart(ctx, ownerId, request);
    expect(prepared.mode).toBe("direct");
    if (prepared.mode !== "direct") throw Error("Expected a new direct upload");
    expect(prepared.uploads.map(item => item.sha256).sort()).toEqual([sha256(score), sha256(track), sha256(notes)].sort());
    expect(await ctx.db.select().from(charts).where(eq(charts.ownerId, ownerId))).toHaveLength(0);

    const trackSha256 = sha256(track);
    for (const upload of prepared.uploads) {
      if (upload.sha256 !== trackSha256) b2.browserPut(upload.url, bytes.get(upload.sha256)!);
    }
    const partial = await prepareDirectChart(ctx, ownerId, request);
    expect(partial.mode).toBe("direct");
    if (partial.mode !== "direct") throw Error("Expected a resumable direct upload");
    expect(partial.sessionId).toBe(prepared.sessionId);
    expect(partial.uploads.map(item => item.sha256)).toEqual([trackSha256]);

    const [trackUpload] = partial.uploads;
    const wrongTrack = new Uint8Array(track);
    wrongTrack[0] = 0;
    b2.browserPut(trackUpload.url, wrongTrack);
    await expect(completeDirectChart(ctx, ownerId, partial.sessionId)).rejects.toMatchObject({ code: "HASH_MISMATCH" });
    expect(b2.promoted).toHaveLength(0);
    expect(await ctx.db.select().from(charts).where(eq(charts.ownerId, ownerId))).toHaveLength(0);

    const uploadedTrack = b2.browserPut(trackUpload.url, track);
    const retry = await prepareDirectChart(ctx, ownerId, request);
    expect(retry).toEqual({ mode: "direct", sessionId: partial.sessionId, uploads: [] });
    const first = await completeDirectChart(ctx, ownerId, partial.sessionId);
    expect(first.publicId).toMatch(/^[1-9][0-9]*$/u);
    expect(b2.promoted).toHaveLength(3);
    expect(b2.promoted.find(item => item.source.sha256 === trackSha256)?.source.versionId).toBe(uploadedTrack.versionId);
    expect(b2.byteReads.every(read => read.length <= 4096)).toBe(true);
    expect([...b2.canonical.keys()].sort()).toEqual([
      publicCasKey(sha256(score), "text/plain"), publicCasKey(sha256(track), "audio/mpeg"),
      publicCasKey(sha256(notes), "application/octet-stream"),
    ].sort());

    const [stored] = await ctx.db.select().from(chartVersions).where(eq(chartVersions.chartId, first.id));
    expect(stored.casManifest?.files.map(({ path }) => path).sort()).toEqual(Object.keys(contents).sort());
    expect(stored.casManifest?.files.find(({ path }) => path.endsWith("/empty.bin"))?.key).toBeNull();
    expect(stored.casManifest?.sourceSize).toBe(usedBytes);
    expect(stored.summary.audio).toEqual({ mime: "audio/mpeg", size: track.byteLength });
    expect(await ctx.db.select().from(files).where(eq(files.ownerId, ownerId))).toHaveLength(0);
    expect(await ctx.db.select().from(uploadSessions).where(eq(uploadSessions.ownerId, ownerId))).toHaveLength(0);

    expect(await prepareDirectChart(ctx, ownerId, request)).toEqual({ mode: "published", result: first });
    const existing = await prepareDirectChart(ctx, ownerId, { ...request, input: { ...request.input, draftId: crypto.randomUUID() } });
    expect(existing.mode).toBe("direct");
    if (existing.mode !== "direct") throw Error("Expected a new publication using existing objects");
    expect(existing.uploads).toHaveLength(0);
    const second = await completeDirectChart(ctx, ownerId, existing.sessionId);
    expect(second.publicId).not.toBe(first.publicId);
    expect(b2.promoted).toHaveLength(3);
    expect(b2.byteReads.every(read => read.length <= 4096)).toBe(true);
    expect(await ctx.db.select().from(charts).where(eq(charts.ownerId, ownerId))).toHaveLength(2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30000);

for (const coverExtension of ["PNG", "JPEG"]) {
  test(`direct publication preserves original suffixes with a ${coverExtension} cover and canonical previews`, async () => {
    if (!process.env.TEST_DATABASE_URL) throw Error("Use a dedicated disposable TEST_DATABASE_URL ending in _test");
    await resetTestDatabase();
    const { deps } = testAppDeps();
    const directory = await mkdtemp(join(tmpdir(), "adxc-direct-suffix-test-"));
    try {
      const keyFile = join(directory, "key");
      await writeFile(keyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
      const journal = { directory: join(directory, "journal"), keyFile, databaseUrl: testDatabaseUrl() };
      await deps.services.db.execute(sql`update storage_journal_progress set exported_sequence=0,chain_hash=null,exported_at=null where id='global'`);
      await initializeJournal(journal);
      const b2 = memoryB2({ allowGeneratedCover: true });
      const ctx: StorageContext = {
        db: deps.services.db, config: await storageFixtureConfig(), driver: noLegacyStorage, publicCas: b2.store,
        boss: deps.services.boss, log: deps.log, exportChartJournal: async () => { await exportJournal(journal); },
      };
      const ownerId = shortId();
      await ctx.db.insert(user).values({ id: ownerId, name: "Direct suffix test", email: `${ownerId}@placeholder.invalid` });
      const score = new TextEncoder().encode("&title=Source suffix fixture\n&inote_4=(120){4}1,2,E\n");
      const track = new Uint8Array(await Bun.file(new URL("../fixtures/silence.flac", import.meta.url)).arrayBuffer());
      const png = new Uint8Array(await sharp({ create: {
        width: 4, height: 3, channels: 3, background: "#2468ac",
      } }).png().toBuffer());
      const jpeg = new Uint8Array(await sharp({ create: {
        width: 3, height: 4, channels: 3, background: "#ca8642",
      } }).jpeg({ quality: 65 }).toBuffer());
      const text = (value: string) => new TextEncoder().encode(value);
      const contents = {
        "Fixture/MAIDATA.TXT": score,
        "Fixture/track.FLAC": track,
        [`Fixture/bg.${coverExtension}`]: coverExtension === "PNG" ? png : jpeg,
        "Fixture/originalcover.jpeg": jpeg,
        "Fixture/extra.PNG": png,
        "Fixture/readme.txt": text("Source extension fixture notes"),
        "Fixture/metadata.JSON": text('{"fixture":"source suffix"}'),
        "Fixture/settings.ini": text("opaque=true"),
        "Fixture/custom.WeIrD123": text("arbitrary safe suffix"),
        "Fixture/single.7": text("single character suffix"),
        "Fixture/long.AbCdEfGhIjKlMnOp": text("sixteen character suffix"),
        "Fixture/extensionless": text("no suffix"),
        "Fixture/invalid.not-safe": text("invalid suffix"),
        "Fixture/toolong.abcdefghijklmnopq": text("seventeen character suffix"),
      };
      const suffixes: Record<string, string> = {
        "Fixture/MAIDATA.TXT": "txt", "Fixture/track.FLAC": "flac",
        [`Fixture/bg.${coverExtension}`]: coverExtension.toLowerCase(),
        "Fixture/originalcover.jpeg": "jpeg", "Fixture/extra.PNG": "png",
        "Fixture/readme.txt": "txt", "Fixture/metadata.JSON": "json", "Fixture/settings.ini": "ini",
        "Fixture/custom.WeIrD123": "weird123", "Fixture/single.7": "7", "Fixture/long.AbCdEfGhIjKlMnOp": "abcdefghijklmnop",
        "Fixture/extensionless": "bin", "Fixture/invalid.not-safe": "bin", "Fixture/toolong.abcdefghijklmnopq": "bin",
      };
      const mimes: Record<string, string> = {
        txt: "text/plain", flac: "audio/flac", png: "image/png", jpeg: "image/jpeg", json: "application/json",
      };
      const bytes = new Map(Object.values(contents).map(file => [sha256(file), file] as const));
      const request = {
        input: { draftId: crypto.randomUUID(), title: "Source suffix fixture" },
        archiveSha256: sha256(`browser source suffix snapshot ${coverExtension}`),
        files: Object.entries(contents).map(([path, file]) => ({ path, size: file.byteLength, sha256: sha256(file) })),
      };
      const invalidTrack = new Uint8Array([0xff, 0xfb, 0x90, 0x44]);
      const invalid = await prepareDirectChart(ctx, ownerId, {
        ...request,
        files: request.files.map(file => file.path.endsWith(".FLAC")
          ? { ...file, size: invalidTrack.byteLength, sha256: sha256(invalidTrack) } : file),
      });
      if (invalid.mode !== "direct") throw Error("Expected a new direct upload");
      for (const upload of invalid.uploads) b2.browserPut(upload.url, bytes.get(upload.sha256) ?? invalidTrack);
      await expect(completeDirectChart(ctx, ownerId, invalid.sessionId)).rejects.toMatchObject({ code: "CHART_ASSET_INVALID" });
      expect(b2.promoted).toHaveLength(0);
      expect(b2.generatedCovers).toHaveLength(0);

      const prepared = await prepareDirectChart(ctx, ownerId, request);
      if (prepared.mode !== "direct") throw Error("Expected a new direct upload");
      expect(prepared.uploads).toHaveLength(bytes.size);
      for (const upload of prepared.uploads) b2.browserPut(upload.url, bytes.get(upload.sha256)!);
      const first = await completeDirectChart(ctx, ownerId, prepared.sessionId);
      const [stored] = await ctx.db.select().from(chartVersions).where(eq(chartVersions.chartId, first.id));
      const manifest = stored.casManifest;
      if (!manifest) throw Error("Expected a persisted CAS manifest");
      expect(manifest.files).toHaveLength(request.files.length);
      const expectedKeys = new Set<string>();
      for (const file of request.files) {
        const suffix = suffixes[file.path];
        const key = `${file.sha256}.${suffix}`;
        expectedKeys.add(key);
        expect(manifest.files.find(original => original.path === file.path)).toEqual({ ...file, key });
        const object = b2.canonical.get(key);
        expect(object?.mime.split(";")[0]).toBe(mimes[suffix] ?? "application/octet-stream");
        expect(object?.bytes).toEqual(bytes.get(file.sha256)!);
      }
      expect(b2.promoted).toHaveLength(expectedKeys.size);
      expect(new Set(b2.promoted.map(object => object.key))).toEqual(expectedKeys);
      for (const promotion of b2.promoted) {
        const file = request.files.find(file => file.path === promotion.sourcePath);
        expect(file?.sha256).toBe(promotion.source.sha256);
        expect(promotion.key).toBe(`${promotion.source.sha256}.${suffixes[promotion.sourcePath]}`);
      }
      expect(manifest.preview.map(asset => asset.role).sort()).toEqual(["audio", "cover", "maidata"]);
      for (const asset of manifest.preview) {
        expect(asset.key).toBe(publicCasKey(asset.sha256, asset.mime));
        const object = b2.canonical.get(asset.key);
        expect(object?.size).toBe(asset.size);
        expect(object?.sha256).toBe(asset.sha256);
        expect(object?.mime).toBe(asset.mime);
        expect(sha256(object!.bytes)).toBe(asset.sha256);
      }
      expect(manifest.preview.find(asset => asset.role === "maidata")?.key).toBe(publicCasKey(sha256(score), "text/plain"));
      expect(manifest.preview.find(asset => asset.role === "audio")?.key).toBe(publicCasKey(sha256(track), "audio/flac"));
      expect(stored.summary.audio).toEqual({ mime: "audio/flac", size: track.byteLength });
      expect(b2.generatedCovers).toHaveLength(1);
      const [generated] = b2.generatedCovers;
      expect(manifest.preview.find(asset => asset.role === "cover")?.key).toBe(generated.key);
      expect(generated.key).toBe(`${generated.sha256}.jpg`);
      expect((await sharp(b2.canonical.get(generated.key)!.bytes).metadata()).format).toBe("jpeg");
      const originalCover = manifest.files.find(file => file.path === "Fixture/originalcover.jpeg")!;
      expect(originalCover.key).toBe(`${sha256(jpeg)}.jpeg`);
      expect(originalCover.key).not.toBe(generated.key);
      expect(b2.canonical.size).toBe(expectedKeys.size + 1);
      expect(await prepareDirectChart(ctx, ownerId, request)).toEqual({ mode: "published", result: first });
      const reused = await prepareDirectChart(ctx, ownerId, { ...request, input: { ...request.input, draftId: crypto.randomUUID() } });
      if (reused.mode !== "direct") throw Error("Expected a new publication using existing originals");
      expect(reused.uploads).toHaveLength(0);
      const second = await completeDirectChart(ctx, ownerId, reused.sessionId);
      expect(second.publicId).not.toBe(first.publicId);
      expect(b2.promoted).toHaveLength(expectedKeys.size);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 30000);
}

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { exportJournal, initializeJournal } from "../../ops/backup/journal";
import { shortId } from "../../src/server/auth/short-id";
import { completeDirectChart, prepareDirectChart } from "../../src/server/charts/direct-publish";
import { charts, chartVersions, files, uploadSessions, user } from "../../src/server/db/schema";
import type { VerifiedChartStaging } from "../../src/server/storage/chart-direct-objects";
import type { ObjectDriver, StorageContext } from "../../src/server/storage/contracts";
import { ObjectMissingError, StorageError } from "../../src/server/storage/errors";
import { publicCasKey, type PublicCasObject, type PublicCasStore, publicCasUrl } from "../../src/server/storage/public-cas";
import { testAppDeps } from "../../src/server/testing/app-deps";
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

function memoryB2() {
  const origin = "https://s3.test.backblaze.invalid";
  const canonical = new Map<string, PublicCasObject & { bytes: Uint8Array<ArrayBuffer> }>();
  const latest = new Map<string, VerifiedChartStaging>();
  const versions = new Map<string, Uint8Array<ArrayBuffer>>();
  const verified = new Map<string, string>();
  const promoted: Array<{ key: string; source: VerifiedChartStaging }> = [];
  const byteReads: Array<{ key: string; length: number }> = [];
  const signed = new Map<string, { key: string; sha256: string; size: number }>();

  const store: PublicCasStore = {
    put: unexpectedIo,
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
      async promote(source, { key, mime }) {
        expect(source.versionId).toBe(verified.get(source.key)!);
        const bytes = versions.get(source.versionId);
        if (!bytes) throw new ObjectMissingError();
        expect(sha256(bytes)).toBe(source.sha256);
        expect(key).toBe(publicCasKey(source.sha256, mime));
        const object = { key, bytes, size: bytes.byteLength, sha256: source.sha256, mime, url: publicCasUrl(key) };
        promoted.push({ key, source });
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

  return { store, canonical, signed, promoted, byteReads, browserPut };
}

test("direct publication uploads only missing loose CAS objects and replays without duplicate writes", async () => {
  if (!process.env.TEST_DATABASE_URL) throw Error("Use a dedicated disposable TEST_DATABASE_URL ending in _test");
  await resetTestDatabase();
  const { deps } = testAppDeps();
  const directory = await mkdtemp(join(tmpdir(), "adxc-direct-publish-test-"));
  try {
    const keyFile = join(directory, "key");
    await writeFile(keyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
    const journal = { directory: join(directory, "journal"), keyFile, databaseUrl: testDatabaseUrl() };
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

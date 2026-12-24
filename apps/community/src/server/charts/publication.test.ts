import { mkdtemp, writeFile } from "node:fs/promises";
import { initializeJournal, exportJournal } from "../../../ops/backup/journal";
import { testDatabaseUrl } from "../testing/services";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { ChartImportSummary, ChartPreviewManifest } from "@/shared/charts";
import {
  charts,
  chartVersions,
  chartPublications,
  blobs,
  blobDerivatives,
  derivedObjects,
  files,
  storageBudget,
  storageUsage,
} from "../db/schema";
import { resetTestDatabase } from "../testing/test-db";
import { prepareTestQueues } from "../testing/test-boss";
import { readyContext, readyOwner as readyOwnerFixture } from "../../../test/storage/ready-file";
import { officialChartFixture } from "../../../test/storage/official-chart-fixture";
import { chartManifestBytes } from "./artifact";
import { recipeBuildFor, CHART_PREVIEW_MIME } from "./recipe";
import { createChart as createChartInService } from "./service";
import { chartRoutes } from "../api/charts";
import { StorageError } from "../storage/errors";
import type { AppEnv } from "../app-env";
import { cleanupStorageFixture } from "../../../test/storage/fixture";
const owners: string[] = [];
const chartIds: string[] = [];
async function readyOwner(...args: Parameters<typeof readyOwnerFixture>) {
  const id = await readyOwnerFixture(...args);
  owners.push(id);
  return id;
}
async function createChart(...args: Parameters<typeof createChartInService>) {
  const chart = await createChartInService(...args);
  chartIds.push(chart.id);
  return chart;
}
afterAll(async () => {
  if (!fixture) return;
  const { db } = fixture.ctx;
  if (chartIds.length) {
    await db.delete(chartPublications).where(inArray(chartPublications.chartId, chartIds));
    await db.update(charts).set({ currentVersionId: null }).where(inArray(charts.id, chartIds));
    await db.delete(chartVersions).where(inArray(chartVersions.chartId, chartIds));
    await db.delete(charts).where(inArray(charts.id, chartIds));
  }
  await cleanupStorageFixture(db, owners, [fixture.policy.id], undefined, true);
}, 30000);
const objects = new Map<string, { bytes: Buffer; mime: string; sha256: string }>();
let fixture: Awaited<ReturnType<typeof readyContext>>;
beforeAll(async () => {
  await resetTestDatabase();
  await prepareTestQueues();
  fixture = await readyContext();
  const directory = await mkdtemp("/tmp/chart-journal-");
  const keyFile = `${directory}/key`;
  await writeFile(keyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
  const journal = { directory: `${directory}/log`, keyFile, databaseUrl: testDatabaseUrl() };
  // Other integration files can replay their own historical checkpoints in the shared test DB.
  const { storageJournalProgress } = await import("../db/schema");
  await fixture.ctx.db
    .update(storageJournalProgress)
    .set({ exportedSequence: 0, chainHash: null, exportedAt: null })
    .where(eq(storageJournalProgress.id, "global"));
  await initializeJournal(journal);
  fixture.ctx.driver = {
    ...fixture.ctx.driver,
    async head({ key }) {
      const o = objects.get(key);
      return o ? { size: o.bytes.length, mime: o.mime, sha256: o.sha256 } : null;
    },
    async get({ key, range }) {
      const o = objects.get(key)!;
      const bytes = range ? o.bytes.subarray(range.start, range.end + 1) : o.bytes;
      return {
        size: bytes.length,
        mime: o.mime,
        sha256: o.sha256,
        body: new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(bytes);
            c.close();
          },
        }),
      };
    },
  };
  fixture.ctx.exportChartJournal = async () => {
    await exportJournal(journal);
  };
}, 30000);
async function chartFile(
  ownerId: string,
  input: {
    title?: string;
    designer?: string;
    maidata?: Uint8Array;
    build?: string;
    state?: "ready" | "processing";
    purpose?: "avatar" | "chart-source";
  } = {},
) {
  const { ctx, policy } = fixture;
  const original = Buffer.from(crypto.randomUUID());
  const sourceSha = createHash("sha256").update(original).digest("hex");
  const maidata = input.maidata ? Buffer.from(input.maidata) : Buffer.from(
    `&title=${input.title ?? ""}\n&inote_4=(120){4}1,2,E\n${crypto.randomUUID()}`,
  );
  const summary: ChartImportSummary = {
    title: input.title ?? "",
    artist: "",
    maidataMd5Base64: createHash("md5").update(maidata).digest("base64"),
    difficulties: [
      { difficulty: 4, ...(input.designer ? { designer: input.designer } : {}), level: null, noteCount: 2, durationMs: 1000, previewSupported: true },
    ],
    warnings: [],
    audio: null,
    hasCover: false,
  };
  const manifest: ChartPreviewManifest = {
    format: 1,
    assets: [
      {
        role: "maidata",
        path: "maidata.txt",
        mime: "text/plain; charset=utf-8",
        size: maidata.length,
        sha256: createHash("sha256").update(maidata).digest("hex"),
        offset: 0,
      },
    ],
    summary,
  };
  const meta = chartManifestBytes(manifest),
    header = Buffer.alloc(12);
  header.write("ADXCPV1\0", "ascii");
  header.writeUInt32LE(meta.length, 8);
  const artifact = Buffer.concat([header, meta, maidata]),
    outputSha = createHash("sha256").update(artifact).digest("hex");
  const [blob] = await ctx.db
    .insert(blobs)
    .values({
      policyId: policy.id,
      sha256: sourceSha,
      key: `sha256/${sourceSha}`,
      size: original.length,
      state: "ready",
      detectedMime: "application/zip",
      verifiedAt: new Date(),
    })
    .returning();
  const [output] = await ctx.db
    .insert(derivedObjects)
    .values({
      policyId: policy.id,
      outputSha256: outputSha,
      key: `sha256/${outputSha}`,
      size: artifact.length,
      mime: CHART_PREVIEW_MIME,
      state: "ready",
      properties: { chartPreview: manifest },
    })
    .returning();
  const [recipe] = await ctx.db
    .insert(blobDerivatives)
    .values({
      sourceBlobId: blob.id,
      recipe: "chart-preview-v1",
      recipeBuild: input.build ?? recipeBuildFor(ctx, "chart-source"),
      derivedObjectId: output.id,
      state: "ready",
    })
    .returning();
  const state = input.state ?? "ready";
  const [file] = await ctx.db
    .insert(files)
    .values({
      ownerId,
      blobId: blob.id,
      originalName: "filename fallback.zip",
      purpose: input.purpose ?? "chart-source",
      size: original.length,
      state,
      retainedUntil: new Date(Date.now() + 86400000),
    })
    .returning();
  await ctx.db
    .insert(storageUsage)
    .values({ userId: ownerId, usedBytes: state === "ready" ? file.size : 0 })
    .onConflictDoUpdate({
      target: storageUsage.userId,
      set: { usedBytes: sql`${storageUsage.usedBytes}+${state === "ready" ? file.size : 0}` },
    });
  await ctx.db
    .update(storageBudget)
    .set({
      originalWritten: sql`${storageBudget.originalWritten}+${file.size}`,
      derivedWritten: sql`${storageBudget.derivedWritten}+${output.size}`,
    })
    .where(eq(storageBudget.id, "global"));
  objects.set(blob.key, { bytes: original, mime: "application/zip", sha256: blob.sha256 });
  objects.set(output.key, {
    bytes: artifact,
    mime: CHART_PREVIEW_MIME,
    sha256: output.outputSha256,
  });
  return { file, blob, output, recipe, summary, artifact, original };
}

test("private DTO explicitly reports unpublished state and publication requires original archive confirmation", async () => {
  const id = await readyOwner(fixture.ctx),
    source = await chartFile(id),
    chart = await createChart(fixture.ctx, id, source.file.id);
  expect(chart).toHaveProperty("publication", null);
});
test("publication rejects official notation in a legacy server draft", async () => {
  const { publishChart, getPublicChart } = await import("./publication");
  const ctx = fixture.ctx, id = await readyOwner(ctx);
  const source = await chartFile(id, { maidata: await officialChartFixture() });
  const chart = await createChart(ctx, id, source.file.id);
  await expect(publishChart(ctx, id, chart.id, {
    expectedRevision: chart.revision,
    versionId: chart.currentVersionId!,
    confirmOriginalArchive: true,
  })).rejects.toMatchObject({ status: 422, code: "CHART_OFFICIAL_NOTATION" });
  await expect(getPublicChart(ctx, chart.id)).rejects.toMatchObject({ status: 404 });
});
test("publication rejects maidata bytes that disagree with the verified legacy source", async () => {
  const { publishChart, getPublicChart } = await import("./publication");
  const ctx = fixture.ctx, id = await readyOwner(ctx), source = await chartFile(id);
  const chart = await createChart(ctx, id, source.file.id);
  const corrupted = {
    ...ctx,
    driver: {
      ...ctx.driver,
      async get(input: Parameters<typeof ctx.driver.get>[0]) {
        const read = await ctx.driver.get(input);
        await read.body.cancel();
        return { ...read, body: new Blob([new Uint8Array(read.size)]).stream() };
      },
    },
  };
  await expect(publishChart(corrupted, id, chart.id, {
    expectedRevision: chart.revision,
    versionId: chart.currentVersionId!,
    confirmOriginalArchive: true,
  })).rejects.toMatchObject({ status: 503 });
  await expect(getPublicChart(ctx, chart.id)).rejects.toMatchObject({ status: 404 });
});
test("author publication route binds the explicitly selected version", async () => {
  const id = await readyOwner(fixture.ctx),
    source = await chartFile(id),
    chart = await createChart(fixture.ctx, id, source.file.id);
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("services", { storage: fixture.ctx } as never);
    c.set("auth", { user: { id } } as never);
    await next();
  });
  app.route("/charts", chartRoutes);
  app.onError((e, c) =>
    c.json(
      { code: e instanceof StorageError ? e.code : "ERROR" },
      e instanceof StorageError ? (e.status as 400) : 500,
    ),
  );
  const response = await app.request(`/charts/${chart.id}/publication`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedRevision: chart.revision,
      versionId: chart.currentVersionId,
      confirmOriginalArchive: true,
    }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    publication: { versionId: chart.currentVersionId },
  });
});

test("publication selects version, snapshots text, enforces CAS and deletion guard, and withdraws idempotently", async () => {
  const { publishChart, withdrawChart, getPublicChart, listPublicCharts } = await import(
    "./publication"
  );
  const { appendChartVersion, updateChart, deleteChartVersion } = await import("./service");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx),
    a = await chartFile(id, { title: "A" }),
    b = await chartFile(id, { title: "B" });
  let chart = await createChart(ctx, id, a.file.id);
  const first = chart.currentVersionId;
  await expect(getPublicChart(ctx, chart.id)).rejects.toMatchObject({ status: 404 });
  chart = await appendChartVersion(ctx, id, chart.id, {
    fileId: b.file.id,
    expectedRevision: chart.revision,
  });
  await expect(
    publishChart(ctx, id, chart.id, {
      expectedRevision: chart.revision,
      versionId: first,
      confirmOriginalArchive: false,
    }),
  ).rejects.toMatchObject({ status: 400 });
  chart = await publishChart(ctx, id, chart.id, {
    expectedRevision: chart.revision,
    versionId: first,
    confirmOriginalArchive: true,
  });
  expect((await getPublicChart(ctx, chart.id)).versionId).toBe(first);
  expect(JSON.stringify(await getPublicChart(ctx, chart.id))).not.toContain("sourceFileId");
  expect(JSON.stringify(await getPublicChart(ctx, chart.id))).not.toContain("placeholder.invalid");
  const stable = await publishChart(ctx, id, chart.id, {
    expectedRevision: chart.revision,
    versionId: first,
    confirmOriginalArchive: true,
  });
  expect(stable.revision).toBe(chart.revision);
  chart = await updateChart(ctx, id, chart.id, {
    expectedRevision: chart.revision,
    title: "Private edit",
  });
  expect((await getPublicChart(ctx, chart.id)).title).toBe("A");
  await expect(
    publishChart(ctx, id, chart.id, {
      expectedRevision: 1,
      versionId: first,
      confirmOriginalArchive: true,
    }),
  ).rejects.toMatchObject({ code: "CHART_CHANGED" });
  await expect(deleteChartVersion(ctx, id, chart.id, first, chart.revision)).rejects.toMatchObject({
    code: "CHART_PUBLISHED_VERSION",
  });
  for (const input of [
    { limit: 51 },
    { limit: 0 },
    { cursor: "a".repeat(257) },
    { cursor: "invalid" },
  ])
    await expect(listPublicCharts(ctx, input)).rejects.toMatchObject({ status: 400 });
  chart = await withdrawChart(ctx, id, chart.id, chart.revision);
  expect(chart.publication).toBeNull();
  expect((await withdrawChart(ctx, id, chart.id, chart.revision)).revision).toBe(chart.revision);
  await expect(getPublicChart(ctx, chart.id)).rejects.toMatchObject({ status: 404 });
});

test("failed durable export closes access and a retry exports the same withdrawal", async () => {
  const { publishChart, withdrawChart, getPublicChart } = await import("./publication");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx),
    source = await chartFile(id);
  let c = await createChart(ctx, id, source.file.id);
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  const failed = {
    ...ctx,
    exportChartJournal: async () => {
      throw new Error("offline");
    },
  };
  await expect(withdrawChart(failed, id, c.id, c.revision)).rejects.toMatchObject({ status: 503 });
  const { getChart } = await import("./service");
  expect(await getChart(ctx, id, c.id)).toMatchObject({
    publicationPending: true,
    publication: null,
  });
  await expect(getPublicChart(ctx, c.id)).rejects.toMatchObject({ status: 404 });
  expect(await withdrawChart(ctx, id, c.id, c.revision)).toMatchObject({
    publicationPending: false,
    publication: null,
  });
});
test("cooling-off hides publication, cancellation restores it and final retention preserves only the public version anonymously", async () => {
  const { publishChart, getPublicChart, listPublicCharts } = await import("./publication");
  const { appendChartVersion } = await import("./service");
  const { requestDeletion, cancelDeletion, purgeUser } = await import("../services/user-deletion");
  const { createDeletionHandlers } = await import("../storage/deletion");
  const { retainsFile } = await import("../storage/references");
  const { user, chartVersions } = await import("../db/schema");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx),
    a = await chartFile(id),
    b = await chartFile(id);
  let c = await createChart(ctx, id, a.file.id);
  const first = c.currentVersionId;
  c = await appendChartVersion(ctx, id, c.id, { fileId: b.file.id, expectedRevision: c.revision });
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: first,
    confirmOriginalArchive: true,
  });
  const formerAuthorId = (await getPublicChart(ctx, c.id)).author!.publicId!;
  const deps = { db: ctx.db, boss: ctx.boss, handlers: createDeletionHandlers(ctx) };
  await requestDeletion(deps, id, { deleteContent: false });
  await expect(getPublicChart(ctx, c.id)).rejects.toMatchObject({ status: 404 });
  await cancelDeletion(deps, id);
  expect((await getPublicChart(ctx, c.id)).versionId).toBe(first);
  await requestDeletion(deps, id, { deleteContent: false });
  await ctx.db
    .update(user)
    .set({ deletionPurgeAt: new Date(Date.now() - 1000) })
    .where(eq(user.id, id));
  expect(await purgeUser(deps, id)).toBe("purged");
  expect((await getPublicChart(ctx, c.id)).author).toBeNull();
  expect((await listPublicCharts(ctx, { author: formerAuthorId })).items).toHaveLength(0);
  expect(await retainsFile(ctx.db, a.file.id)).toBe(true);
  expect(await retainsFile(ctx.db, b.file.id)).toBe(false);
  expect((await ctx.db.select().from(files).where(eq(files.id, a.file.id)))[0]).toMatchObject({
    ownerId: null,
    originalName: "removed",
    state: "ready",
  });
  expect(
    await ctx.db.select().from(chartVersions).where(eq(chartVersions.id, c.currentVersionId)),
  ).toHaveLength(0);
});

test("anonymous HTTP authorizes before HEAD, Range, conditional responses and asset reads", async () => {
  const { publicChartRoutes } = await import("../api/public-charts");
  const { publishChart, withdrawChart } = await import("./publication");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx),
    a = await chartFile(id, { title: "Public / title" });
  let c = await createChart(ctx, id, a.file.id);
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  const data = new Map([
    [a.blob.key, { bytes: a.original, mime: "application/zip", sha256: a.blob.sha256 }],
    [a.output.key, { bytes: a.artifact, mime: CHART_PREVIEW_MIME, sha256: a.output.outputSha256 }],
  ]);
  const memory = {
    ...ctx,
    driver: {
      ...ctx.driver,
      async head({ key }: { key: string }) {
        const d = data.get(key);
        return d ? { size: d.bytes.length, mime: d.mime, sha256: d.sha256 } : null;
      },
      async get({ key, range }: { key: string; range?: { start: number; end: number } }) {
        const d = data.get(key)!;
        const bytes = range ? d.bytes.subarray(range.start, range.end + 1) : d.bytes;
        return {
          size: bytes.length,
          mime: d.mime,
          sha256: d.sha256,
          body: new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(bytes);
              c.close();
            },
          }),
        };
      },
    },
  };
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("services", { storage: memory } as never);
    c.set("clientIp", "public-test");
    await next();
  });
  app.route("/charts", publicChartRoutes);
  app.onError((e, c) =>
    c.json(
      { code: e instanceof StorageError ? e.code : "ERROR" },
      e instanceof StorageError ? (e.status as 400) : 500,
    ),
  );
  const path = `/charts/${c.id}/download`,
    etag = `"sha256-${a.blob.sha256}"`;
  const response = await app.request(path, { headers: { range: "bytes=0-3" } });
  expect(response.status).toBe(206);
  expect(Buffer.from(await response.arrayBuffer())).toEqual(a.original.subarray(0, 4));
  expect(response.headers.get("content-disposition")).not.toContain("filename fallback");
  expect((await app.request(path, { method: "HEAD" })).status).toBe(200);
  expect((await app.request(path, { headers: { "if-none-match": etag } })).status).toBe(304);
  const asset = await app.request(`/charts/${c.id}/versions/${c.currentVersionId}/assets/maidata`);
  expect(asset.status).toBe(200);
  expect(await asset.text()).toContain("&inote_4");
  await withdrawChart(ctx, id, c.id, c.revision);
  for (const init of [
    { method: "HEAD" },
    { headers: { range: "bytes=0-3" } },
    { headers: { "if-none-match": etag } },
  ] as RequestInit[]) {
    const denied = await app.request(path, init);
    expect(denied.status).toBe(404);
    expect(denied.headers.get("cache-control")).toBe("private, no-store");
  }
  expect(
    (await app.request(`/charts/${c.id}/versions/${c.currentVersionId}/assets/maidata`)).status,
  ).toBe(404);
});
test("anonymous streams reject excess work and cancellation releases the slot", async () => {
  const { createPublicStreamLimiter } = await import("./public-streams");
  const stream = createPublicStreamLimiter(),
    req = new Request("https://example.test");
  const operation = async () => new Response(new ReadableStream());
  const a = await stream("ip", req, operation),
    b = await stream("ip", req, operation);
  await expect(stream("ip", req, operation)).rejects.toMatchObject({ status: 429 });
  await a.body!.cancel();
  const c = await stream("ip", req, operation);
  await b.body!.cancel();
  await c.body!.cancel();
  const active = [];
  for (let i = 0; i < 16; i++) active.push(await stream(`ip-${i}`, req, operation));
  await expect(stream("extra", req, operation)).rejects.toMatchObject({ status: 429 });
  await Promise.all(active.map((r) => r.body!.cancel()));
});

test("replay against an old publication never restores a withdrawn or superseded version", async () => {
  const { publishChart, withdrawChart, getPublicChart } = await import("./publication");
  const { appendChartVersion } = await import("./service");
  const { charts, chartPublications, storageTombstones, storageJournalProgress } = await import(
    "../db/schema"
  );
  const { replayJournal } = await import("../../../ops/backup/restore");
  const { Client } = await import("pg");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx),
    a = await chartFile(id),
    b = await chartFile(id);
  let c = await createChart(ctx, id, a.file.id);
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  const [oldChart] = await ctx.db.select().from(charts).where(eq(charts.id, c.id)),
    [oldPub] = await ctx.db
      .select()
      .from(chartPublications)
      .where(eq(chartPublications.chartId, c.id));
  c = await appendChartVersion(ctx, id, c.id, { fileId: b.file.id, expectedRevision: c.revision });
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  const [progress] = await ctx.db.select().from(storageJournalProgress);
  const records = (await ctx.db.select().from(storageTombstones))
    .filter(
      (r) =>
        r.kind === "chart_permission" &&
        r.payload &&
        "chartId" in r.payload &&
        r.payload.chartId === c.id,
    )
    .map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), payload: r.payload ?? undefined }));
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    await ctx.db.update(charts).set(oldChart).where(eq(charts.id, c.id));
    await ctx.db.update(chartPublications).set(oldPub).where(eq(chartPublications.chartId, c.id));
    await replayJournal(client, records, {
      sequence: progress.exportedSequence,
      hash: progress.chainHash!,
      capturedAt: progress.exportedAt!.toISOString(),
    });
    expect((await getPublicChart(ctx, c.id)).versionId).toBe(c.currentVersionId);
    c = await withdrawChart(ctx, id, c.id, c.revision);
    const [withdrawal] = await ctx.db
      .select()
      .from(storageTombstones)
      .where(
        eq(
          storageTombstones.sequence,
          (await ctx.db.select().from(charts).where(eq(charts.id, c.id)))[0].publicationSequence,
        ),
      );
    await ctx.db.update(charts).set(oldChart).where(eq(charts.id, c.id));
    await ctx.db.insert(chartPublications).values(oldPub);
    await replayJournal(
      client,
      [
        {
          ...withdrawal,
          createdAt: withdrawal.createdAt.toISOString(),
          payload: withdrawal.payload ?? undefined,
        },
      ],
      {
        sequence: withdrawal.sequence,
        hash: (await ctx.db.select().from(storageJournalProgress))[0].chainHash!,
        capturedAt: withdrawal.createdAt.toISOString(),
      },
    );
    await expect(getPublicChart(ctx, c.id)).rejects.toMatchObject({ status: 404 });
  } finally {
    await client.end();
  }
});

test("publish rejects another chart's version, blocked data, unready originals and missing physical objects", async () => {
  const { publishChart } = await import("./publication");
  const { blobBlocks } = await import("../db/schema");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx),
    other = await readyOwner(ctx),
    a = await chartFile(id),
    b = await chartFile(other);
  const c = await createChart(ctx, id, a.file.id),
    foreign = await createChart(ctx, other, b.file.id),
    input = {
      expectedRevision: c.revision,
      versionId: c.currentVersionId,
      confirmOriginalArchive: true,
    };
  await expect(
    publishChart(ctx, id, c.id, { ...input, versionId: foreign.currentVersionId }),
  ).rejects.toMatchObject({ status: 404 });
  await ctx.db.insert(blobBlocks).values({ sha256: a.blob.sha256, reasonCode: "TEST" });
  await expect(publishChart(ctx, id, c.id, input)).rejects.toMatchObject({
    code: "CHART_FILE_NOT_READY",
  });
  await ctx.db.delete(blobBlocks).where(eq(blobBlocks.sha256, a.blob.sha256));
  await ctx.db.update(files).set({ state: "processing" }).where(eq(files.id, a.file.id));
  await expect(publishChart(ctx, id, c.id, input)).rejects.toMatchObject({
    code: "CHART_FILE_NOT_READY",
  });
  await ctx.db.update(files).set({ state: "ready" }).where(eq(files.id, a.file.id));
  const missing = { ...ctx, driver: { ...ctx.driver, head: async () => null } };
  await expect(publishChart(missing, id, c.id, input)).rejects.toMatchObject({ status: 503 });
});

test("restoring before final deletion retains only the latest permission and removes author identity and private history", async () => {
  const { publishChart, getPublicChart } = await import("./publication"),
    { appendChartVersion } = await import("./service");
  const { requestDeletion, purgeUser } = await import("../services/user-deletion"),
    { createDeletionHandlers } = await import("../storage/deletion");
  const {
    charts,
    chartVersions,
    chartPublications,
    user,
    storageTombstones,
    storageJournalProgress,
  } = await import("../db/schema");
  const { replayJournal } = await import("../../../ops/backup/restore"),
    { Client } = await import("pg");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx),
    a = await chartFile(id),
    b = await chartFile(id);
  let c = await createChart(ctx, id, a.file.id);
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  c = await appendChartVersion(ctx, id, c.id, { fileId: b.file.id, expectedRevision: c.revision });
  const [oldChart] = await ctx.db.select().from(charts).where(eq(charts.id, c.id)),
    [oldPub] = await ctx.db
      .select()
      .from(chartPublications)
      .where(eq(chartPublications.chartId, c.id)),
    [oldUser] = await ctx.db.select().from(user).where(eq(user.id, id));
  const versions = await ctx.db.select().from(chartVersions).where(eq(chartVersions.chartId, c.id));
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  const deps = { db: ctx.db, boss: ctx.boss, handlers: createDeletionHandlers(ctx) };
  await requestDeletion(deps, id, { deleteContent: false });
  await ctx.db
    .update(user)
    .set({ deletionPurgeAt: new Date(Date.now() - 1000) })
    .where(eq(user.id, id));
  await purgeUser(deps, id);
  const [head] = await ctx.db.select().from(storageJournalProgress);
  const records = (
    await ctx.db.select().from(storageTombstones).orderBy(storageTombstones.sequence)
  )
    .filter((r) => r.sequence > oldChart.publicationSequence)
    .map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), payload: r.payload ?? undefined }));
  await ctx.db.transaction(async tx => {
    // A physical PG snapshot loads user data before its post-data registration trigger.
    // Reproduce that restore operation; ordinary registrations must never reuse this identity.
    await tx.execute(sql`set local session_replication_role=replica`);
    await tx.insert(user).values(oldUser);
  });
  await ctx.db.update(charts).set(oldChart).where(eq(charts.id, c.id));
  for (const v of versions)
    await ctx.db
      .insert(chartVersions)
      .values(v)
      .onConflictDoUpdate({ target: chartVersions.id, set: v });
  for (const f of [a.file, b.file]) await ctx.db.update(files).set(f).where(eq(files.id, f.id));
  await ctx.db.update(chartPublications).set(oldPub).where(eq(chartPublications.chartId, c.id));
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    await replayJournal(client, records, {
      sequence: head.exportedSequence,
      hash: head.chainHash!,
      capturedAt: head.exportedAt!.toISOString(),
    });
  } finally {
    await client.end();
  }
  expect(await getPublicChart(ctx, c.id)).toMatchObject({
    versionId: c.currentVersionId,
    author: null,
  });
  expect(await ctx.db.select().from(user).where(eq(user.id, id))).toHaveLength(0);
  expect(
    (await ctx.db.select().from(chartVersions).where(eq(chartVersions.chartId, c.id))).map(
      (v) => v.id,
    ),
  ).toEqual([c.currentVersionId]);
  expect((await ctx.db.select().from(files).where(eq(files.id, a.file.id)))[0]).toMatchObject({
    ownerId: null,
    state: "deleted",
    originalName: "removed",
  });
});
test("replay with the latest authorized version absent closes access without choosing the old public version", async () => {
  const { publishChart, getPublicChart } = await import("./publication"),
    { appendChartVersion } = await import("./service");
  const { charts, chartVersions, chartPublications, storageTombstones, storageJournalProgress } =
    await import("../db/schema");
  const { replayJournal } = await import("../../../ops/backup/restore"),
    { Client } = await import("pg");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx),
    a = await chartFile(id),
    b = await chartFile(id);
  let c = await createChart(ctx, id, a.file.id);
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  const oldVersion = c.currentVersionId;
  const [oldChart] = await ctx.db.select().from(charts).where(eq(charts.id, c.id)),
    [oldPub] = await ctx.db
      .select()
      .from(chartPublications)
      .where(eq(chartPublications.chartId, c.id));
  c = await appendChartVersion(ctx, id, c.id, { fileId: b.file.id, expectedRevision: c.revision });
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  const [latest] = await ctx.db.select().from(charts).where(eq(charts.id, c.id));
  const [fact] = await ctx.db
      .select()
      .from(storageTombstones)
      .where(eq(storageTombstones.sequence, latest.publicationSequence)),
    [head] = await ctx.db.select().from(storageJournalProgress);
  await ctx.db.update(chartPublications).set(oldPub).where(eq(chartPublications.chartId, c.id));
  await ctx.db.update(charts).set(oldChart).where(eq(charts.id, c.id));
  await ctx.db.delete(chartVersions).where(eq(chartVersions.id, c.currentVersionId));
  const diagnostics: unknown[] = [];
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    await replayJournal(
      client,
      [{ ...fact, createdAt: fact.createdAt.toISOString(), payload: fact.payload ?? undefined }],
      {
        sequence: head.exportedSequence,
        hash: head.chainHash!,
        capturedAt: head.exportedAt!.toISOString(),
      },
      { onChartPending: (diagnostic: unknown) => diagnostics.push(diagnostic) },
    );
  } finally {
    await client.end();
  }
  expect(diagnostics).toEqual([
    { code: "CHART_PUBLICATION_RESTORE_PENDING", chartId: c.id, versionId: c.currentVersionId },
  ]);
  await expect(getPublicChart(ctx, c.id)).rejects.toMatchObject({ status: 404 });
  expect((await ctx.db.select().from(charts).where(eq(charts.id, c.id)))[0].currentVersionId).toBe(
    oldVersion,
  );
});
test("whole-chart deletion and final delete-content both revoke durably and remain retryable after exporter failure", async () => {
  const { publishChart, getPublicChart } = await import("./publication"),
    { deleteChart } = await import("./service");
  const { requestDeletion, purgeUser } = await import("../services/user-deletion"),
    { createDeletionHandlers } = await import("../storage/deletion"),
    { user } = await import("../db/schema");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx);
  let c = await createChart(ctx, id, (await chartFile(id)).file.id);
  c = await publishChart(ctx, id, c.id, {
    expectedRevision: c.revision,
    versionId: c.currentVersionId,
    confirmOriginalArchive: true,
  });
  const failed = {
    ...ctx,
    exportChartJournal: async () => {
      throw new Error("offline");
    },
  };
  await expect(deleteChart(failed, id, c.id, c.revision)).rejects.toMatchObject({ status: 503 });
  await expect(getPublicChart(ctx, c.id)).rejects.toMatchObject({ status: 404 });
  await deleteChart(ctx, id, c.id, c.revision);
  let d = await createChart(ctx, id, (await chartFile(id)).file.id);
  d = await publishChart(ctx, id, d.id, {
    expectedRevision: d.revision,
    versionId: d.currentVersionId,
    confirmOriginalArchive: true,
  });
  const deps = { db: ctx.db, boss: ctx.boss, handlers: createDeletionHandlers(failed) };
  await expect(requestDeletion(deps, id, { deleteContent: true })).rejects.toMatchObject({ status: 503 });
  await ctx.db
    .update(user)
    .set({ deletionPurgeAt: new Date(Date.now() - 1000) })
    .where(eq(user.id, id));
  await expect(purgeUser(deps, id)).rejects.toMatchObject({ status: 503 });
  await expect(getPublicChart(ctx, d.id)).rejects.toMatchObject({ status: 404 });
  expect(await purgeUser({ ...deps, handlers: createDeletionHandlers(ctx) }, id)).toBe("skipped");
});

test("lost-response read-back cannot report a publication successful before its durable checkpoint", async () => {
  const { publishChart, getPublicChart } = await import("./publication");
  const { getChart } = await import("./service");
  const ctx = fixture.ctx,
    id = await readyOwner(ctx);
  const chart = await createChart(ctx, id, (await chartFile(id)).file.id);
  const input = {
    expectedRevision: chart.revision,
    versionId: chart.currentVersionId,
    confirmOriginalArchive: true,
  };
  const failed = {
    ...ctx,
    exportChartJournal: async () => {
      throw new Error("offline");
    },
  };
  await expect(publishChart(failed, id, chart.id, input)).rejects.toMatchObject({ status: 503 });
  expect(await getChart(ctx, id, chart.id)).toMatchObject({
    publicationPending: true,
    publication: { versionId: chart.currentVersionId },
  });
  const pendingNumber = (await getChart(ctx, id, chart.id)).publicId;
  expect(pendingNumber).toMatch(/^[1-9][0-9]*$/);
  await expect(getPublicChart(ctx, pendingNumber!)).rejects.toMatchObject({ status: 404 });
  await expect(getPublicChart(ctx, chart.id)).rejects.toMatchObject({ status: 404 });
  expect(await publishChart(ctx, id, chart.id, input)).toMatchObject({
    publicId: pendingNumber,
    publicationPending: false,
    publication: { versionId: chart.currentVersionId },
  });
});

// A dedicated real PostgreSQL connection pauses a SELECT after its server snapshot,
// while a separate connection commits the conflicting write. No sleeps or product hooks.
async function interleavedChartRead<T>(
  run: (ctx: typeof fixture.ctx) => Promise<T>,
  between: () => Promise<void>,
) {
  const { Client } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const schema = await import("../db/schema");
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  const execute = client.query.bind(client) as (
    config: unknown,
    values?: unknown,
  ) => Promise<unknown>;
  let fired = false;
  client.query = (async (config: string | { text: string }, values?: unknown) => {
    const result = await execute(config, values);
    const text = typeof config === "string" ? config : config.text;
    if (!fired && text.includes('from "charts"') && text.includes('inner join "user"')) {
      fired = true;
      await between();
    }
    return result;
  }) as typeof client.query;
  try {
    const result = await run({
      ...fixture.ctx,
      db: drizzle({ client, schema, casing: "snake_case" }),
    });
    expect(fired).toBe(true);
    return result;
  } finally {
    await client.end();
  }
}
for (const change of ["withdraw", "replace"] as const) {
  test(`GET publication snapshot stays coherent across a failed concurrent ${change}`, async () => {
    const { getChart, appendChartVersion } = await import("./service");
    const { publishChart, withdrawChart } = await import("./publication");
    const ctx = fixture.ctx,
      owner = await readyOwner(ctx);
    let chart = await createChart(ctx, owner, (await chartFile(owner)).file.id);
    chart = await publishChart(ctx, owner, chart.id, {
      expectedRevision: chart.revision,
      versionId: chart.currentVersionId,
      confirmOriginalArchive: true,
    });
    const selected = chart.currentVersionId;
    chart = await appendChartVersion(ctx, owner, chart.id, {
      fileId: (await chartFile(owner)).file.id,
      expectedRevision: chart.revision,
    });
    const failed = {
      ...ctx,
      exportChartJournal: async () => {
        throw new Error("offline");
      },
    };
    const read = await interleavedChartRead(
      (c) => getChart(c, owner, chart.id),
      async () => {
        await expect(
          change === "withdraw"
            ? withdrawChart(failed, owner, chart.id, chart.revision)
            : publishChart(failed, owner, chart.id, {
                expectedRevision: chart.revision,
                versionId: chart.currentVersionId,
                confirmOriginalArchive: true,
              }),
        ).rejects.toMatchObject({ status: 503 });
      },
    );
    expect(read).toMatchObject({
      revision: chart.revision,
      publication: { versionId: selected },
      publicationPending: false,
    });
    expect(await getChart(ctx, owner, chart.id)).toMatchObject({
      revision: chart.revision + 1,
      publicationPending: true,
    });
    await ctx.exportChartJournal!();
  });
}
for (const action of ["publish", "withdraw"] as const) {
  test(`${action} response rereads a coherent snapshot after its barrier and a later pending mutation`, async () => {
    const { getChart } = await import("./service");
    const { publishChart, withdrawChart } = await import("./publication");
    const ctx = fixture.ctx,
      owner = await readyOwner(ctx);
    let chart = await createChart(ctx, owner, (await chartFile(owner)).file.id);
    if (action === "withdraw")
      chart = await publishChart(ctx, owner, chart.id, {
        expectedRevision: chart.revision,
        versionId: chart.currentVersionId,
        confirmOriginalArchive: true,
      });
    const failed = {
      ...ctx,
      exportChartJournal: async () => {
        throw new Error("offline");
      },
    };
    const racing = {
      ...ctx,
      exportChartJournal: async () => {
        await ctx.exportChartJournal!();
        const current = await getChart(ctx, owner, chart.id);
        await expect(
          action === "publish"
            ? withdrawChart(failed, owner, chart.id, current.revision)
            : publishChart(failed, owner, chart.id, {
                expectedRevision: current.revision,
                versionId: current.currentVersionId,
                confirmOriginalArchive: true,
              }),
        ).rejects.toMatchObject({ status: 503 });
      },
    };
    const response =
      action === "publish"
        ? await publishChart(racing, owner, chart.id, {
            expectedRevision: chart.revision,
            versionId: chart.currentVersionId,
            confirmOriginalArchive: true,
          })
        : await withdrawChart(racing, owner, chart.id, chart.revision);
    expect(response).toMatchObject({
      revision: chart.revision + 2,
      publicationPending: true,
      publication: action === "publish" ? null : { versionId: chart.currentVersionId },
    });
    await ctx.exportChartJournal!();
  });
}

for (const missing of ["derivative", "version"] as const) {
  test(`retention replay preserves an anonymous recovery anchor when the authorized ${missing} is missing`, async () => {
    const { publishChart, getPublicChart } = await import("./publication");
    const { appendChartVersion } = await import("./service");
    const { requestDeletion, purgeUser } = await import("../services/user-deletion");
    const { createDeletionHandlers } = await import("../storage/deletion");
    const { retainsFile } = await import("../storage/references");
    const { user, storageTombstones, storageJournalProgress } = await import("../db/schema");
    const { replayJournal } = await import("../../../ops/backup/restore");
    const { Client } = await import("pg");
    const ctx = fixture.ctx,
      owner = await readyOwner(ctx),
      selected = await chartFile(owner),
      secret = await chartFile(owner);
    let chart = await createChart(ctx, owner, selected.file.id);
    const selectedId = chart.currentVersionId;
    chart = await publishChart(ctx, owner, chart.id, {
      expectedRevision: chart.revision,
      versionId: selectedId,
      confirmOriginalArchive: true,
    });
    chart = await appendChartVersion(ctx, owner, chart.id, {
      expectedRevision: chart.revision,
      fileId: secret.file.id,
    });
    const [oldChart] = await ctx.db.select().from(charts).where(eq(charts.id, chart.id));
    const [oldUser] = await ctx.db.select().from(user).where(eq(user.id, owner));
    const versions = await ctx.db
      .select()
      .from(chartVersions)
      .where(eq(chartVersions.chartId, chart.id));
    const deps = { db: ctx.db, boss: ctx.boss, handlers: createDeletionHandlers(ctx) };
    await requestDeletion(deps, owner, { deleteContent: false });
    await ctx.db
      .update(user)
      .set({ deletionPurgeAt: new Date(0) })
      .where(eq(user.id, owner));
    await purgeUser(deps, owner);
    const [head] = await ctx.db.select().from(storageJournalProgress);
    const records = (
      await ctx.db.select().from(storageTombstones).orderBy(storageTombstones.sequence)
    )
      .filter((r) => r.sequence > oldChart.publicationSequence)
      .map((r) => ({
        ...r,
        payload: r.payload ?? undefined,
        createdAt: r.createdAt.toISOString(),
      }));
    await ctx.db.transaction(async tx => {
    // A physical PG snapshot loads user data before its post-data registration trigger.
    // Reproduce that restore operation; ordinary registrations must never reuse this identity.
    await tx.execute(sql`set local session_replication_role=replica`);
    await tx.insert(user).values(oldUser);
  });
    await ctx.db.delete(chartPublications).where(eq(chartPublications.chartId, chart.id));
    await ctx.db
      .update(charts)
      .set({ ...oldChart, currentVersionId: null })
      .where(eq(charts.id, chart.id));
    for (const version of versions)
      await ctx.db.insert(chartVersions).values(version).onConflictDoNothing();
    for (const source of [selected, secret])
      await ctx.db.update(files).set(source.file).where(eq(files.id, source.file.id));
    if (missing === "version")
      await ctx.db.delete(chartVersions).where(eq(chartVersions.id, selectedId));
    else
      await ctx.db
        .update(blobDerivatives)
        .set({ state: "pending" })
        .where(eq(blobDerivatives.id, selected.recipe.id));
    const client = new Client({ connectionString: testDatabaseUrl() });
    await client.connect();
    const replay = (diagnostics: unknown[]) =>
      replayJournal(
        client,
        records,
        {
          sequence: head.exportedSequence,
          hash: head.chainHash!,
          capturedAt: head.exportedAt!.toISOString(),
        },
        { onChartPending: (d) => diagnostics.push(d) },
      );
    try {
      const pending: unknown[] = [];
      await replay(pending);
      expect(pending).toEqual([
        { code: "CHART_PUBLICATION_RESTORE_PENDING", chartId: chart.id, versionId: selectedId },
      ]);
      await expect(getPublicChart(ctx, chart.id)).rejects.toMatchObject({ status: 404 });
      expect((await ctx.db.select().from(charts).where(eq(charts.id, chart.id)))[0]).toMatchObject({
        ownerId: null,
        currentVersionId: missing === "version" ? null : selectedId,
      });
      expect(await ctx.db.select().from(user).where(eq(user.id, owner))).toHaveLength(0);
      expect(
        await ctx.db
          .select()
          .from(chartVersions)
          .where(eq(chartVersions.id, chart.currentVersionId)),
      ).toHaveLength(0);
      if (missing === "derivative") {
        expect(await retainsFile(ctx.db, selected.file.id)).toBe(true);
        expect(
          (await ctx.db.select().from(files).where(eq(files.id, selected.file.id)))[0],
        ).toMatchObject({ ownerId: null, state: "ready", originalName: "removed" });
      }
      // A second replay must not delete the already anonymous anchor or its live source.
      await replay([]);
      if (missing === "version") {
        await ctx.db
          .update(files)
          .set({ ...selected.file, ownerId: null, originalName: "removed" })
          .where(eq(files.id, selected.file.id));
        await ctx.db.insert(chartVersions).values(versions.find((v) => v.id === selectedId)!);
      } else
        await ctx.db
          .update(blobDerivatives)
          .set({ state: "ready" })
          .where(eq(blobDerivatives.id, selected.recipe.id));
      const recovered: unknown[] = [];
      await replay(recovered);
      expect(recovered).toEqual([]);
      expect(await getPublicChart(ctx, chart.id)).toMatchObject({
        versionId: selectedId,
        author: null,
      });
      expect(await retainsFile(ctx.db, selected.file.id)).toBe(true);
      expect(
        (await ctx.db.select().from(chartVersions).where(eq(chartVersions.chartId, chart.id))).map(
          (v) => v.id,
        ),
      ).toEqual([selectedId]);
    } finally {
      await client.end();
    }
  });
}

test("invalid permission payload is rejected before it can enter the journal outbox", async () => {
  const { recordPermission } = await import("./publication-journal");
  const { storageTombstones } = await import("../db/schema");
  const chartId = crypto.randomUUID();
  let rejected = false;
  const rollback = new Error("test rollback");
  await fixture.ctx.db
    .transaction(async (tx) => {
      try {
        await recordPermission(
          tx,
          chartId,
          1,
          {
            versionId: crypto.randomUUID(),
            description: "", credits: "", tags: [], releaseNote: "",
            title: "😀".repeat(121),
            artist: "",
            publishedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          new Date(),
        );
      } catch {
        rejected = true;
      }
      expect(
        await tx
          .select()
          .from(storageTombstones)
          .where(sql`${storageTombstones.payload}->>'chartId'=${chartId}`),
      ).toHaveLength(0);
      throw rollback;
    })
    .catch((error) => {
      if (error !== rollback) throw error;
    });
  expect(rejected).toBe(true);
});

test("non-BMP metadata exports at 61 and 120 code points and does not block subsequent withdrawals or retained-user facts", async () => {
  const { publishChart, withdrawChart } = await import("./publication");
  const { updateChart } = await import("./service");
  const { requestDeletion, purgeUser } = await import("../services/user-deletion");
  const { createDeletionHandlers } = await import("../storage/deletion");
  const { user, storageJournalProgress } = await import("../db/schema");
  const ctx = fixture.ctx,
    owner = await readyOwner(ctx),
    other = await readyOwner(ctx);
  let target = await createChart(ctx, other, (await chartFile(other)).file.id);
  target = await publishChart(ctx, other, target.id, {
    expectedRevision: target.revision,
    versionId: target.currentVersionId,
    confirmOriginalArchive: true,
  });
  let chart = await createChart(ctx, owner, (await chartFile(owner)).file.id);
  for (const count of [61, 120]) {
    chart = await updateChart(ctx, owner, chart.id, {
      expectedRevision: chart.revision,
      title: "😀".repeat(count),
      artist: "🎵".repeat(count),
    });
    chart = await publishChart(ctx, owner, chart.id, {
      expectedRevision: chart.revision,
      versionId: chart.currentVersionId,
      confirmOriginalArchive: true,
    });
    expect(chart.publicationPending).toBe(false);
  }
  await expect(
    updateChart(ctx, owner, chart.id, {
      expectedRevision: chart.revision,
      title: "😀".repeat(121),
    }),
  ).rejects.toMatchObject({ status: 400 });
  const [published] = await ctx.db.select().from(storageJournalProgress);
  expect(await withdrawChart(ctx, other, target.id, target.revision)).toMatchObject({
    publication: null,
    publicationPending: false,
  });
  const deps = { db: ctx.db, boss: ctx.boss, handlers: createDeletionHandlers(ctx) };
  await requestDeletion(deps, owner, { deleteContent: false });
  await ctx.db
    .update(user)
    .set({ deletionPurgeAt: new Date(0) })
    .where(eq(user.id, owner));
  expect(await purgeUser(deps, owner)).toBe("purged");
  const [retained] = await ctx.db.select().from(storageJournalProgress);
  expect(retained.exportedSequence).toBeGreaterThan(published.exportedSequence);
});


test("public number is allocated only once at first publication and survives withdrawal and account deletion", async () => {
  const { publishChart, withdrawChart } = await import("./publication");
  const { getChart } = await import("./service");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), source = await chartFile(owner);
  let chart = await createChart(ctx, owner, source.file.id);
  expect(chart).toHaveProperty("publicId", null);
  const firstAttempts = await Promise.allSettled([0, 1].map(() => publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true })));
  expect(firstAttempts.some(r => r.status === "fulfilled")).toBe(true);
  await ctx.exportChartJournal!();
  chart = await getChart(ctx, owner, chart.id);
  const number = (chart as typeof chart & { publicId: string }).publicId;
  expect((await ctx.db.execute(sql`select count(*)::int as n from chart_public_ids where chart_id=${chart.id}::uuid`)).rows).toEqual([{ n: 1 }]);
  expect(number).toMatch(/^[1-9][0-9]*$/);
  const attempts = await Promise.allSettled([0, 1].map(() => publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true })));
  expect(attempts.every(r => r.status === "fulfilled")).toBe(true);
  chart = await withdrawChart(ctx, owner, chart.id, chart.revision);
  expect(chart).toHaveProperty("publicId", number);
  chart = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  expect(chart).toHaveProperty("publicId", number);
  expect(await getChart(ctx, owner, chart.id)).toHaveProperty("publicId", number);
  const { user } = await import("../db/schema");
  const { createDeletionHandlers } = await import("../storage/deletion");
  const { requestDeletion, purgeUser } = await import("../services/user-deletion");
  const deps = { db: ctx.db, boss: ctx.boss, handlers: createDeletionHandlers(ctx) };
  await requestDeletion(deps, owner, { deleteContent: true });
  await ctx.db.update(user).set({ deletionPurgeAt: new Date(0) }).where(eq(user.id, owner));
  expect(await purgeUser(deps, owner)).toBe("purged");
  const retained = await ctx.db.execute(sql`select public_id::text as id from chart_public_ids where chart_id=${chart.id}::uuid`);
  expect(retained.rows).toEqual([{ id: number }]);
});

test("journal replay reserves a missing chart number, advances allocation, and rejects remapping", async () => {
  const { replayChartPermission } = await import("../../../ops/backup/chart-replay");
  const { Client } = await import("pg");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), source = await chartFile(owner);
  const chart = await createChart(ctx, owner, source.file.id);
  const client = new Client({ connectionString: testDatabaseUrl() }); await client.connect();
  const missingChart = crypto.randomUUID();
  const fact = { version: 1 as const, chartId: missingChart, revision: 2, publicId: "9007199254740993", publication: null };
  const record = { sequence: 1000000, kind: "chart_permission" as const, userId: null, fileId: null, sha256: null, generation: null, createdAt: new Date().toISOString(), payload: fact };
  try {
    await replayChartPermission(client, record, fact);
    expect((await client.query("select public_id::text as id from chart_public_ids where chart_id=$1", [missingChart])).rows).toEqual([{ id: "9007199254740993" }]);
    const next = await client.query("insert into chart_public_ids(chart_id) values($1) returning public_id::text as id", [chart.id]);
    expect(next.rows[0].id).toBe("9007199254740994");
    await replayChartPermission(client, record, fact);
    expect((await client.query("select nextval('chart_public_ids_public_id_seq')::text as id")).rows[0].id).toBe("9007199254740995");
    await expect(replayChartPermission(client, record, { ...fact, publicId: "9007199254740996" })).rejects.toThrow();
    await expect(replayChartPermission(client, record, { ...fact, chartId: chart.id })).rejects.toThrow();
    const legacy = { ...fact }; delete (legacy as { publicId?: string }).publicId;
    await replayChartPermission(client, record, legacy);
    expect((await client.query("select public_id::text as id from chart_public_ids where chart_id=$1", [missingChart])).rows[0].id).toBe("9007199254740993");
  } finally { await client.end(); }
});


test("numeric-ID migration backfills first publication order from 1 without numbering private drafts", async () => {
  const { Client } = await import("pg");
  const { readFile } = await import("node:fs/promises");
  const owner = await readyOwner(fixture.ctx);
  const chartsToMigrate = [];
  for (let i = 0; i < 3; i++) chartsToMigrate.push(await createChart(fixture.ctx, owner, (await chartFile(owner)).file.id));
  const [withdrawn, published, privateDraft] = chartsToMigrate;
  const c = new Client({ connectionString: testDatabaseUrl() }); await c.connect();
  try {
    await c.query("begin");
    await c.query("drop table chart_public_ids");
    await c.query("delete from chart_publications");
    await c.query("create temp table storage_tombstones (like public.storage_tombstones including all) on commit drop");
    await c.query(`insert into chart_publications(chart_id,version_id,title,artist,published_at,updated_at) values($1,$2,'Published','','2020-01-01','2020-01-01')`, [published.id, published.currentVersionId]);
    const snapshot = { versionId: withdrawn.currentVersionId, title: "Withdrawn", artist: "", publishedAt: "2019-01-01T00:00:00.000Z", updatedAt: "2019-01-01T00:00:00.000Z" };
    await c.query("insert into storage_tombstones(kind,payload) values('chart_permission',$1)", [JSON.stringify({ version: 1, chartId: withdrawn.id, revision: 2, publication: snapshot })]);
    const migration = await readFile(new URL("../db/migrations/0012_chart_public_ids.sql", import.meta.url), "utf8");
    await c.query(migration);
    expect((await c.query("select chart_id,public_id::text as id from chart_public_ids order by public_id")).rows).toEqual([{ chart_id: withdrawn.id, id: "1" }, { chart_id: published.id, id: "2" }]);
    expect((await c.query("select 1 from chart_public_ids where chart_id=$1", [privateDraft.id])).rowCount).toBe(0);
    const facts = (await c.query("select payload from storage_tombstones where payload ? 'publicId' order by (payload->>'publicId')::bigint")).rows;
    expect(facts.map(r => r.payload.publicId)).toEqual(["1", "2"]);
    expect(facts[0].payload.publication).toBeNull();
    const { permissionFact } = await import("@/shared/chart-journal");
    expect(facts.every(r => permissionFact.safeParse(r.payload).success)).toBe(true);
    expect((await c.query("insert into chart_public_ids(chart_id) values($1) returning public_id::text as id", [privateDraft.id])).rows[0].id).toBe("3");
  } finally { await c.query("rollback"); await c.end(); }
});

test("pre-numbering backup migration seeds durable journal mappings before assigning historical numbers", async () => {
  const { Client } = await import("pg");
  const { readFile } = await import("node:fs/promises");
  const owner = await readyOwner(fixture.ctx), chart = await createChart(fixture.ctx, owner, (await chartFile(owner)).file.id), missing = crypto.randomUUID();
  const c = new Client({ connectionString: testDatabaseUrl() }); await c.connect();
  try {
    await c.query("begin"); await c.query("drop table chart_public_ids");
    await c.query("delete from chart_publications");
    await c.query("create temp table storage_tombstones (like public.storage_tombstones including all) on commit drop");
    await c.query(`insert into chart_publications(chart_id,version_id,title,artist,published_at,updated_at) values($1,$2,'Old snapshot','','2020-01-01','2020-01-01')`, [chart.id, chart.currentVersionId]);
    await c.query("select set_config('astrodx.restore_chart_public_ids',$1,true)", [JSON.stringify([{ chartId: missing, publicId: "1" }, { chartId: chart.id, publicId: "2" }])]);
    await c.query(await readFile(new URL("../db/migrations/0012_chart_public_ids.sql", import.meta.url), "utf8"));
    expect((await c.query("select chart_id,public_id::text as id from chart_public_ids order by public_id")).rows).toEqual([{ chart_id: missing, id: "1" }, { chart_id: chart.id, id: "2" }]);
    expect((await c.query("select count(*)::int as n from storage_tombstones")).rows[0].n).toBe(0);
    expect((await c.query("select nextval('chart_public_ids_public_id_seq')::text as id")).rows[0].id).toBe("3");
  } finally { await c.query("rollback"); await c.end(); }
});


test("numeric and UUID public routes resolve the same publication and reauthorize every representation", async () => {
  const { publishChart, withdrawChart, getPublicChart, listPublicCharts } = await import("./publication");
  const { publicChartRoutes } = await import("../api/public-charts");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), source = await chartFile(owner);
  let chart = await createChart(ctx, owner, source.file.id);
  chart = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const number = chart.publicId!;
  expect(await getPublicChart(ctx, number)).toEqual(await getPublicChart(ctx, chart.id));
  expect(await getPublicChart(ctx, chart.id.toUpperCase())).toHaveProperty("publicId", number);
  expect((await listPublicCharts(ctx, { limit: 50 })).items.find(c => c.id === chart.id)).toHaveProperty("publicId", number);
  for (const invalid of ["0", "01", "+1", "-1", "1e3", "1.0", "9223372036854775808", "1".repeat(200)])
    await expect(getPublicChart(ctx, invalid)).rejects.toMatchObject({ status: 404 });
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => { c.set("services", { storage: ctx } as never); c.set("clientIp", "numeric-route-test"); await next(); });
  app.route("/charts", publicChartRoutes);
  app.onError((e, c) => c.json({ code: e instanceof StorageError ? e.code : "ERROR" }, e instanceof StorageError ? (e.status as 400) : 500));
  for (const id of [number, chart.id]) {
    const asset = await app.request(`/charts/${id}/versions/${chart.currentVersionId}/assets/maidata`);
    expect(asset.status).toBe(200); expect(await asset.text()).toContain("&inote_4");
    const response = await app.request(`/charts/${id}/download`, { headers: { range: "bytes=0-3" } });
    expect(response.status).toBe(206); expect(Buffer.from(await response.arrayBuffer())).toEqual(source.original.subarray(0,4));
  }
  chart = await withdrawChart(ctx, owner, chart.id, chart.revision);
  for (const id of [number, chart.id]) for (const suffix of ["", "/download", `/versions/${chart.currentVersionId}/assets/maidata`]) for (const method of ["GET", "HEAD"]) {
    const response = await app.request(`/charts/${id}${suffix}`, { method, headers: { range: "bytes=0-3", "if-none-match": "*" } });
    expect(response.status).toBe(404); expect(response.headers.get("cache-control")).toBe("private, no-store");
  }
});


test("restoring a legacy publication issues a durable number before a later restore with newer allocations", async () => {
  const { publishChart, getPublicChart } = await import("./publication");
  const { publicationDto } = await import("./service");
  const { replayJournal } = await import("../../../ops/backup/restore");
  const { storageTombstones, storageJournalProgress, chartPublicIds } = await import("../db/schema");
  const { Client } = await import("pg");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), a = await createChart(ctx, owner, (await chartFile(owner)).file.id);
  const now = new Date();
  const publication = { description: "", credits: "", tags: [], releaseNote: "", chartId: a.id, versionId: a.currentVersionId, title: a.title, artist: a.artist, publishedAt: now, updatedAt: now };
  await ctx.db.insert(chartPublications).values(publication);
  const [legacy] = await ctx.db.insert(storageTombstones).values({ kind: "chart_permission", payload: { version: 1, chartId: a.id, revision: 2, publication: (({aliases:_aliases,...legacy})=>legacy)(publicationDto({...publication,aliases:[]})) } }).returning();
  await ctx.db.update(charts).set({ revision: 2, publicationSequence: legacy.sequence }).where(eq(charts.id, a.id));
  await ctx.exportChartJournal!();
  const client = new Client({ connectionString: testDatabaseUrl() }); await client.connect();
  try {
    const [head] = await ctx.db.select().from(storageJournalProgress);
    await replayJournal(client, [{ ...legacy, createdAt: legacy.createdAt.toISOString(), payload: legacy.payload! }], { sequence: head.exportedSequence, hash: head.chainHash!, capturedAt: head.exportedAt!.toISOString() });
    const [identity] = await ctx.db.select().from(chartPublicIds).where(eq(chartPublicIds.chartId, a.id));
    expect(identity?.publicId.toString()).toMatch(/^[1-9][0-9]*$/);
    await expect(getPublicChart(ctx, identity.publicId.toString())).rejects.toMatchObject({ status: 404 });
    await ctx.exportChartJournal!();
    expect(await getPublicChart(ctx, identity.publicId.toString())).toHaveProperty("id", a.id);
    let b = await createChart(ctx, owner, (await chartFile(owner)).file.id);
    b = await publishChart(ctx, owner, b.id, { expectedRevision: b.revision, versionId: b.currentVersionId, confirmOriginalArchive: true });
    const facts = (await ctx.db.select().from(storageTombstones)).filter(r => r.kind === "chart_permission" && r.payload && "chartId" in r.payload && [a.id, b.id].includes(r.payload.chartId)).map(r => ({ ...r, createdAt: r.createdAt.toISOString(), payload: r.payload! }));
    const [latest] = await ctx.db.select().from(storageJournalProgress);
    await client.query("delete from chart_public_ids where chart_id=any($1::uuid[])", [[a.id,b.id]]); // Simulate restoring the same pre-numbering dump.
    await replayJournal(client, facts, { sequence: latest.exportedSequence, hash: latest.chainHash!, capturedAt: latest.exportedAt!.toISOString() });
    expect(await getPublicChart(ctx, identity.publicId.toString())).toHaveProperty("id", a.id);
    expect(await getPublicChart(ctx, b.publicId!)).toHaveProperty("id", b.id);
    expect((await ctx.db.select().from(storageJournalProgress))[0].exportedSequence).toBe(latest.exportedSequence);
  } finally { await client.end(); }
});


test("replay refuses an unverified snapshot numeric permission even when no chart needs a number", async () => {
  const { publishChart } = await import("./publication");
  const { replayJournal } = await import("../../../ops/backup/restore");
  const { storageJournalProgress } = await import("../db/schema");
  const { Client } = await import("pg");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), chart = await createChart(ctx, owner, (await chartFile(owner)).file.id);
  const [head] = await ctx.db.select().from(storageJournalProgress);
  await expect(publishChart({ ...ctx, exportChartJournal: async () => { throw new Error("offline"); } }, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true })).rejects.toMatchObject({ status: 503 });
  const client = new Client({ connectionString: testDatabaseUrl() }); await client.connect();
  try {
    await expect(replayJournal(client, [], { sequence: head.exportedSequence, hash: head.chainHash ?? "0".repeat(64), capturedAt: head.exportedAt?.toISOString() ?? "1970-01-01T00:00:00.000Z" })).rejects.toThrow("STORAGE_RESTORE_CLOSED");
  } finally { await client.end(); await ctx.exportChartJournal!(); }
});

test("dashboard moderation requires recent login, a public snapshot and matching revision", async () => {
  const { dashRoutes } = await import("../api/dash");
  const { userPublicIds, chartModerations } = await import("../db/schema");
  const { HTTPException } = await import("hono/http-exception");
  const { publishChart } = await import("./publication");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), admin = await readyOwner(ctx);
  const draft = await createChart(ctx, owner, (await chartFile(owner)).file.id);
  let chart = await createChart(ctx, owner, (await chartFile(owner)).file.id);
  chart = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const [identity] = await ctx.db.select().from(userPublicIds).where(eq(userPublicIds.userId, admin));
  let createdAt = new Date(Date.now() - 11 * 60000);
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("services", { db: ctx.db, storage: ctx, adminPublicIds: [identity.publicId.toString()] } as never);
    c.set("auth", { user: { id: admin }, session: { createdAt } } as never);
    await next();
  });
  app.route("/dash", dashRoutes);
  app.onError((e, c) => c.json({ code: e instanceof StorageError ? e.code : "ERROR" }, e instanceof StorageError || e instanceof HTTPException ? (e.status as 400) : 500));
  const moderate = (id: string, body: unknown) => app.request(`/dash/charts/${id}/moderation`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const input = { expectedRevision: chart.revision, reason: "Public archive violates rules" };
  const stale = await moderate(chart.id, input);
  expect(stale.status).toBe(403);
  expect(await stale.json()).toMatchObject({ error: { code: "REAUTH_REQUIRED" } });
  createdAt = new Date();
  for (const invalid of [{ ...input, reason: " " }, { ...input, reason: "😀".repeat(501) }, { ...input, expectedRevision: 0 }, { ...input, confirm: false }])
    expect((await moderate(chart.id, invalid)).status).toBe(400);
  expect((await moderate(draft.id, { ...input, expectedRevision: draft.revision })).status).toBe(409);
  expect((await moderate(chart.id, { ...input, expectedRevision: chart.revision - 1 })).status).toBe(409);
  expect(await ctx.db.select().from(chartModerations).where(eq(chartModerations.chartId, chart.id))).toHaveLength(0);
  expect((await moderate(chart.id, input)).status).toBe(200);
});

test("dashboard moderation commits one immutable public snapshot and closes every public representation before its journal barrier recovers", async () => {
  const { moderateChart, dashCharts, dashPage } = await import("../services/dash");
  const { publishChart, getPublicChart, listPublicCharts } = await import("./publication");
  const { updateChart, getChart } = await import("./service");
  const { user, userPublicIds, chartModerations, storageTombstones, storageJournalProgress } = await import("../db/schema");
  const { publicChartRoutes } = await import("../api/public-charts");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), admin = await readyOwner(ctx);
  let chart = await createChart(ctx, owner, (await chartFile(owner, { title: "Public original" })).file.id);
  chart = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const [actorId] = await ctx.db.select().from(userPublicIds).where(eq(userPublicIds.userId, admin));
  const actor = { id: admin, publicId: actorId.publicId.toString() };
  const before = chart.revision;
  await expect(moderateChart({ ...ctx, exportChartJournal: async () => { throw new Error("offline"); } }, actor, chart.id, { expectedRevision: before, reason: "  First decision  " })).rejects.toMatchObject({ status: 503 });
  const [first] = await ctx.db.select().from(chartModerations).where(eq(chartModerations.chartId, chart.id));
  const [progress] = await ctx.db.select().from(storageJournalProgress);
  expect(first).toMatchObject({ revision: before + 1, reason: "First decision", actorId: admin, actorPublicId: actorId.publicId, publication: { title: "Public original" } });
  expect(first.journalSequence).toBeGreaterThan(progress.exportedSequence);
  expect(await ctx.db.select().from(chartPublications).where(eq(chartPublications.chartId, chart.id))).toHaveLength(0);
  const pending = await dashCharts(ctx.db, dashPage({ cursor: String(BigInt(chart.publicId!) - 1n), limit: "1" }));
  expect(pending.items[0]).toMatchObject({ id: chart.id, status: "moderated", pending: true, title: "Public original" });
  await expect(getPublicChart(ctx, chart.publicId!)).rejects.toMatchObject({ status: 404 });
  expect((await listPublicCharts(ctx, { limit: 50 })).items.some(row => row.id === chart.id)).toBe(false);
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => { c.set("services", { storage: ctx } as never); await next(); });
  app.route("/charts", publicChartRoutes);
  app.onError((e, c) => c.json({ code: e instanceof StorageError ? e.code : "ERROR" }, e instanceof StorageError ? (e.status as 400) : 500));
  for (const id of [chart.id, chart.publicId!]) for (const suffix of ["", "/download", `/versions/${chart.currentVersionId}/assets/maidata`]) for (const method of ["GET", "HEAD"]) {
    const denied = await app.request(`/charts/${id}${suffix}`, { method, headers: { range: "bytes=0-3", "if-none-match": "*" } });
    expect(denied.status).toBe(404);
    expect(denied.headers.get("cache-control")).toBe("private, no-store");
  }
  chart = await getChart(ctx, owner, chart.id);
  chart = await updateChart(ctx, owner, chart.id, { expectedRevision: chart.revision, title: "PRIVATE DRAFT SECRET", artist: "PRIVATE ARTIST SECRET" });
  await ctx.db.update(user).set({ name: "PRIVATE NEW AUTHOR NAME" }).where(eq(user.id, owner));
  await expect(publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true })).rejects.toMatchObject({ status: 409, code: "CHART_MODERATED" });
  await ctx.db.update(user).set({ status: "pending_deletion" }).where(eq(user.id, owner));
  const retried = await moderateChart(ctx, actor, chart.id.toUpperCase(), { expectedRevision: 1, reason: "Attempt to replace first decision" });
  expect(retried).toMatchObject({ title: "Public original", status: "moderated", pending: false, moderation: { reason: "First decision" }, author: { name: "test" } });
  expect(JSON.stringify(retried)).not.toContain("PRIVATE");
  const [unchanged] = await ctx.db.select().from(chartModerations).where(eq(chartModerations.chartId, chart.id));
  expect(unchanged).toEqual(first);
  const facts = await ctx.db.select().from(storageTombstones).where(sql`${storageTombstones.kind}='chart_permission' and ${storageTombstones.payload}->>'chartId'=${chart.id} and ${storageTombstones.payload} ? 'moderation'`);
  expect(facts).toHaveLength(1);
  expect(facts[0].payload).toMatchObject({ publication: null, moderation: { reason: "First decision", publication: { title: "Public original" } } });
});

test("restore preserves a moderation with no chart and older permission or anonymous retention cannot resurrect it", async () => {
  const { moderateChart } = await import("../services/dash");
  const { publishChart } = await import("./publication");
  const { userPublicIds, chartModerations, storageTombstones } = await import("../db/schema");
  const { replayChartPermission, replayDeletedUserCharts } = await import("../../../ops/backup/chart-replay");
  const { Client } = await import("pg");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), admin = await readyOwner(ctx);
  let chart = await createChart(ctx, owner, (await chartFile(owner, { title: "Restore public snapshot" })).file.id);
  chart = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const publication = chart.publication!;
  const [actor] = await ctx.db.select().from(userPublicIds).where(eq(userPublicIds.userId, admin));
  await moderateChart(ctx, { id: admin, publicId: actor.publicId.toString() }, chart.id, { expectedRevision: chart.revision, reason: "Permanent takedown" });
  const [fact] = await ctx.db.select().from(storageTombstones).where(sql`${storageTombstones.kind}='chart_permission' and ${storageTombstones.payload}->>'chartId'=${chart.id} and ${storageTombstones.payload} ? 'moderation'`);
  const record = { ...fact, createdAt: fact.createdAt.toISOString(), payload: fact.payload ?? undefined };
  const c = new Client({ connectionString: testDatabaseUrl() }); await c.connect();
  try {
    await c.query("begin");
    await c.query("update charts set current_version_id=null where id=$1", [chart.id]);
    await c.query("delete from chart_versions where chart_id=$1", [chart.id]);
    await c.query("delete from charts where id=$1", [chart.id]);
    await c.query("delete from chart_moderations where chart_id=$1", [chart.id]);
    await replayChartPermission(c, record, fact.payload);
    expect((await c.query("select reason from chart_moderations where chart_id=$1", [chart.id])).rows).toEqual([{ reason: "Permanent takedown" }]);
    const {aliases:_oldAliases,...oldPublication}=publication;
    const oldFact = { version: 1 as const, chartId: chart.id, publicId: chart.publicId!, revision: 2, publication:oldPublication };
    await replayChartPermission(c, { ...record, sequence: fact.sequence - 1 }, oldFact);
    await replayDeletedUserCharts(c, { ...record, sequence: fact.sequence + 1, kind: "user_deleted", userId: owner, payload: { version: 1, retained: [oldFact] } });
    expect((await c.query("select 1 from chart_publications where chart_id=$1", [chart.id])).rowCount).toBe(0);
    expect((await c.query("select 1 from charts where id=$1", [chart.id])).rowCount).toBe(0);
    expect((await c.query("select reason from chart_moderations where chart_id=$1", [chart.id])).rows).toEqual([{ reason: "Permanent takedown" }]);
  } finally { await c.query("rollback"); await c.end(); }
  expect((await ctx.db.select().from(chartModerations).where(eq(chartModerations.chartId, chart.id)))[0].reason).toBe("Permanent takedown");
});


test("discovery searches published text literally and scopes cursors, difficulty and durable author works", async () => {
  const { publishChart, withdrawChart, getPublicChart, listPublicCharts } = await import("./publication");
  const { updateChart } = await import("./service");
  const { user } = await import("../db/schema");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), other = await readyOwner(ctx), tag = crypto.randomUUID();
  await ctx.db.update(user).set({ name: `${tag} Publisher` }).where(eq(user.id, owner));
  const publish = async (id: string, title: string) => {
    const draft = await createChart(ctx, id, (await chartFile(id, { title })).file.id);
    return publishChart(ctx, id, draft.id, { expectedRevision: draft.revision, versionId: draft.currentVersionId, confirmOriginalArchive: true });
  };
  let a = await publish(owner, `${tag} 星テスト %_ Alpha`);
  const b = await publish(owner, `${tag} 星テスト Beta`);
  await publish(other, `${tag} Other`);
  const author = (await getPublicChart(ctx, a.id)).author!.publicId!;
  expect(author).toBeTruthy();
  const own = await listPublicCharts(ctx, { author });
  expect(new Set(own.items.map(row => row.id))).toEqual(new Set([a.id, b.id]));
  expect((await listPublicCharts(ctx, { q: `${tag} publisher` })).items.map(row => row.id).sort()).toEqual([a.id, b.id].sort());
  expect((await listPublicCharts(ctx, { q: "%_" })).items.map(row => row.id)).toContain(a.id);
  expect((await listPublicCharts(ctx, { q: "%_" })).items.map(row => row.id)).not.toContain(b.id);
  expect((await listPublicCharts(ctx, { q: "星テスト", author, difficulty: "4" })).items).toHaveLength(2);
  expect((await listPublicCharts(ctx, { q: tag, difficulty: "5" })).items).toHaveLength(0);
  expect((await listPublicCharts(ctx, { q: a.publicId! })).items.map(row => row.id)).toContain(a.id);
  const first = await listPublicCharts(ctx, { q: tag, limit: 1 });
  const second = await listPublicCharts(ctx, { q: tag, limit: 1, cursor: first.nextCursor! });
  expect(first.nextCursor).toBeTruthy();
  expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
  for (const changed of [{ q: "different" }, { q: tag, sort: "published" }, { q: tag, difficulty: "4" }, { q: tag, author }])
    await expect(listPublicCharts(ctx, { ...changed, cursor: first.nextCursor! })).rejects.toMatchObject({ status: 400 });
  a = await updateChart(ctx, owner, a.id, { title: `${tag} PrivateOnly`, expectedRevision: a.revision });
  expect((await listPublicCharts(ctx, { q: `${tag} PrivateOnly` })).items).toHaveLength(0);
  expect((await listPublicCharts(ctx, { q: "%_", author })).items.map(row => row.id)).toEqual([a.id]);
  await ctx.db.update(user).set({ status: "pending_deletion" }).where(eq(user.id, owner));
  try { expect((await listPublicCharts(ctx, { author })).items).toHaveLength(0); }
  finally { await ctx.db.update(user).set({ status: "active" }).where(eq(user.id, owner)); }
  await withdrawChart(ctx, owner, a.id, a.revision);
  expect((await listPublicCharts(ctx, { author })).items.map(row => row.id)).toEqual([b.id]);
});


test("private favorites remain isolated, idempotent and removable after withdrawal", async () => {
  const { publishChart, withdrawChart } = await import("./publication");
  const { addFavorite, removeFavorite, listFavorites, favoriteState } = await import("../services/favorites");
  const ctx = fixture.ctx, author = await readyOwner(ctx), viewer = await readyOwner(ctx), other = await readyOwner(ctx);
  let chart = await createChart(ctx, author, (await chartFile(author, { title: "Favorite public snapshot" })).file.id);
  chart = await publishChart(ctx, author, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  await Promise.all([addFavorite(ctx, viewer, chart.publicId!), addFavorite(ctx, viewer, chart.publicId!)]);
  expect((await listFavorites(ctx, viewer)).items).toHaveLength(1);
  expect((await listFavorites(ctx, other)).items).toHaveLength(0);
  expect(await favoriteState(ctx, other, chart.publicId!)).toEqual({ favorited: false });
  await withdrawChart(ctx, author, chart.id, chart.revision);
  const unavailable = await listFavorites(ctx, viewer);
  expect(unavailable.items).toEqual([{ publicId: chart.publicId!, addedAt: expect.any(String), chart: null }]);
  expect(JSON.stringify(unavailable)).not.toContain("Favorite public snapshot");
  await removeFavorite(ctx, other, chart.publicId!);
  expect(await favoriteState(ctx, viewer, chart.publicId!)).toEqual({ favorited: true });
  await removeFavorite(ctx, viewer, chart.publicId!);
  expect((await listFavorites(ctx, viewer)).items).toHaveLength(0);
});

test("reports preserve the first submission, require a current public version and durable separate moderation", async () => {
  const { publishChart, withdrawChart } = await import("./publication");
  const { createChartReport, listMyReports, listDashReports, resolveChartReport } = await import("../services/chart-reports");
  const { moderateChart } = await import("../services/dash");
  const { userPublicIds } = await import("../db/schema");
  const ctx = fixture.ctx, author = await readyOwner(ctx), reporter = await readyOwner(ctx), other = await readyOwner(ctx), admin = await readyOwner(ctx);
  let chart = await createChart(ctx, author, (await chartFile(author, { title: "Report public snapshot" })).file.id);
  chart = await publishChart(ctx, author, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const input = { versionId: chart.publication!.versionId, category: "broken" as const, details: "Preview issue" };
  const reports = await Promise.all([createChartReport(ctx, reporter, chart.publicId!, input), createChartReport(ctx, reporter, chart.publicId!, input)]);
  expect(reports[0]!.id).toBe(reports[1]!.id);
  expect((await listMyReports(ctx, other)).items).toHaveLength(0);
  await expect(createChartReport(ctx, other, chart.publicId!, { ...input, versionId: crypto.randomUUID() })).rejects.toMatchObject({ code: "REPORT_CHANGED" });
  const duplicate = await createChartReport(ctx, reporter, chart.publicId!, { ...input, details: "Do not overwrite" });
  expect(duplicate.details).toBe("Preview issue");
  const [identity] = await ctx.db.select().from(userPublicIds).where(eq(userPublicIds.userId, admin));
  const actor = { id: admin, publicId: identity.publicId.toString() };
  await expect(resolveChartReport(ctx, actor, duplicate.id, { status: "actioned", note: "Removed" })).rejects.toMatchObject({ code: "REPORT_MODERATION_REQUIRED" });
  await moderateChart(ctx, actor, chart.id, { expectedRevision: chart.revision, reason: "Reviewed file issue" });
  expect(await resolveChartReport(ctx, actor, duplicate.id, { status: "actioned", note: "Removed" })).toMatchObject({ status: "actioned", note: "Removed" });
  expect(await resolveChartReport(ctx, actor, duplicate.id, { status: "dismissed", note: "Cannot overwrite" })).toMatchObject({ status: "actioned", note: "Removed" });
  expect((await listDashReports(ctx, "resolved")).items.some(row => row.id === duplicate.id)).toBe(true);
  expect((await listMyReports(ctx, reporter)).items[0]).toMatchObject({ chart: null, status: "actioned" });
  expect((await createChartReport(ctx, reporter, chart.publicId!, input)).id).toBe(duplicate.id);
  let withdrawn = await createChart(ctx, author, (await chartFile(author, { title: "Withdrawn report" })).file.id);
  withdrawn = await publishChart(ctx, author, withdrawn.id, { expectedRevision: withdrawn.revision, versionId: withdrawn.currentVersionId, confirmOriginalArchive: true });
  await withdrawChart(ctx, author, withdrawn.id, withdrawn.revision);
  await expect(createChartReport(ctx, other, withdrawn.publicId!, { ...input, versionId: withdrawn.currentVersionId })).rejects.toMatchObject({ status: 404 });
});

test("account-level favorites cap serializes concurrent insertions and private rows cascade on account purge", async () => {
  const { publishChart } = await import("./publication");
  const { addFavorite, listFavorites } = await import("../services/favorites");
  const { createChartReport } = await import("../services/chart-reports");
  const { chartFavorites, chartReports, user } = await import("../db/schema");
  const ctx = fixture.ctx, author = await readyOwner(ctx), viewer = await readyOwner(ctx);
  const publish = async () => { const c = await createChart(ctx, author, (await chartFile(author)).file.id); return publishChart(ctx, author, c.id, { expectedRevision: c.revision, versionId: c.currentVersionId, confirmOriginalArchive: true }); };
  const a = await publish(), b = await publish();
  await ctx.db.insert(chartFavorites).values(Array.from({ length: 999 }, (_, i) => ({ userId: viewer, chartId: crypto.randomUUID(), publicId: BigInt(1000000 + i) })));
  const outcomes = await Promise.allSettled([addFavorite(ctx, viewer, a.publicId!), addFavorite(ctx, viewer, b.publicId!)]);
  expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect(outcomes.filter(result => result.status === "rejected")).toHaveLength(1);
  const first = await listFavorites(ctx, viewer, { limit: 1 });
  expect(first.nextCursor).toBeTruthy();
  await expect(listFavorites(ctx, author, { cursor: first.nextCursor! })).rejects.toMatchObject({ status: 400 });
  await createChartReport(ctx, viewer, a.publicId!, { versionId: a.currentVersionId, category: "other", details: "Private reporter details" });
  await ctx.db.delete(user).where(eq(user.id, viewer));
  expect(await ctx.db.select().from(chartFavorites).where(eq(chartFavorites.userId, viewer))).toHaveLength(0);
  expect(await ctx.db.select().from(chartReports).where(eq(chartReports.reporterId, viewer))).toHaveLength(0);
});

test("report daily and open caps are enforced after duplicate detection", async () => {
  const { publishChart } = await import("./publication");
  const { createChartReport } = await import("../services/chart-reports");
  const { chartReports } = await import("../db/schema");
  const ctx = fixture.ctx, author = await readyOwner(ctx), reporter = await readyOwner(ctx);
  let chart = await createChart(ctx, author, (await chartFile(author)).file.id);
  chart = await publishChart(ctx, author, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const rows = Array.from({ length: 10 }, (_, i) => ({ reporterId: reporter, chartId: crypto.randomUUID(), publicId: BigInt(2000000 + i), versionId: crypto.randomUUID(), title: "Previously public", artist: "", category: "other" as const, details: "Fixture" }));
  await ctx.db.insert(chartReports).values(rows);
  const input = { versionId: chart.currentVersionId, category: "other" as const, details: "An issue" };
  await expect(createChartReport(ctx, reporter, chart.publicId!, input)).rejects.toMatchObject({ code: "REPORT_LIMIT", status: 429 });
  await ctx.db.update(chartReports).set({ createdAt: new Date(Date.now() - 2 * 86400000) }).where(eq(chartReports.reporterId, reporter));
  await ctx.db.insert(chartReports).values(rows.map(row => ({ ...row, chartId: crypto.randomUUID(), versionId: crypto.randomUUID(), createdAt: new Date(Date.now() - 2 * 86400000) })));
  await expect(createChartReport(ctx, reporter, chart.publicId!, input)).rejects.toMatchObject({ code: "REPORT_LIMIT", status: 429 });
});

test("metadata and selected release note publish atomically and later draft edits stay private until explicit republish", async () => {
  const { publishChart, getPublicChart } = await import("./publication"), { updateChart } = await import("./service");
  const { storageTombstones } = await import("../db/schema");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), source = await chartFile(owner);
  let chart = await createChart(ctx, owner, source.file.id);
  chart = await updateChart(ctx, owner, chart.id, { expectedRevision: chart.revision, description: "Public description\nSecond line", credits: "Public source", tags: [" ＡＢＣ "], releaseNote: { versionId: chart.currentVersionId, text: "Public note" } });
  chart = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const snapshot = { description: "Public description\nSecond line", credits: "Public source", tags: [{ key: "abc", label: "ＡＢＣ" }], releaseNote: "Public note" };
  expect(await getPublicChart(ctx, chart.publicId!)).toMatchObject(snapshot);
  chart = await updateChart(ctx, owner, chart.id, { expectedRevision: chart.revision, description: "Unpublished draft", credits: "Private source", tags: ["private"], releaseNote: { versionId: chart.currentVersionId, text: "Unpublished note" } });
  expect(await getPublicChart(ctx, chart.publicId!)).toMatchObject(snapshot);
  await expect(publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision - 1, versionId: chart.currentVersionId, confirmOriginalArchive: true })).rejects.toMatchObject({ code: "CHART_CHANGED" });
  chart = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const next = { description: "Unpublished draft", credits: "Private source", tags: [{ key: "private", label: "private" }], releaseNote: "Unpublished note" };
  expect(await getPublicChart(ctx, chart.publicId!)).toMatchObject(next);
  const facts = await ctx.db.select().from(storageTombstones).where(sql`${storageTombstones.payload}->>'chartId'=${chart.id}`).orderBy(storageTombstones.sequence);
  expect(facts.at(-1)?.payload).toMatchObject({ publication: next });
  const replay = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision - 1, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  expect(replay.revision).toBe(chart.revision);
});
test("public tags, designer search and related ranking never read private metadata or invisible targets", async () => {
  const { publishChart, getPublicChart, listPublicCharts, suggestPublicChartTags, relatedPublicCharts, withdrawChart } = await import("./publication");
  const { updateChart } = await import("./service");
  const ctx = fixture.ctx, owner = await readyOwner(ctx), key = `tag${crypto.randomUUID().slice(0,8)}`, extra = `extra${crypto.randomUUID().slice(0,8)}`, privateKey = `secret${crypto.randomUUID().slice(0,8)}`, designer = `Designer${crypto.randomUUID().slice(0,8)}`;
  const published = [];
  for (const tags of [[key, extra], [key, extra], [key]]) {
    let chart = await createChart(ctx, owner, (await chartFile(owner, { designer })).file.id);
    chart = await updateChart(ctx, owner, chart.id, { expectedRevision: chart.revision, tags });
    published.push(await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true }));
  }
  let draft = await createChart(ctx, owner, (await chartFile(owner)).file.id);
  draft = await updateChart(ctx, owner, draft.id, { expectedRevision: draft.revision, tags: [key] });
  const [source, both, one] = published;
  expect((await listPublicCharts(ctx, { tag: key })).items.map(chart => chart.id).sort()).toEqual(published.map(chart => chart.id).sort());
  expect((await listPublicCharts(ctx, { q: designer })).items.map(chart => chart.id).sort()).toEqual(published.map(chart => chart.id).sort());
  expect(await suggestPublicChartTags(ctx, key)).toEqual([{ key, label: key, count: 3 }]);
  expect((await relatedPublicCharts(ctx, source.id)).map(chart => chart.id)).toEqual([both.id, one.id]);
  await updateChart(ctx, owner, source.id, { expectedRevision: source.revision, tags: [privateKey] });
  expect((await listPublicCharts(ctx, { tag: privateKey })).items).toEqual([]);
  expect(await suggestPublicChartTags(ctx, privateKey)).toEqual([]);
  expect((await getPublicChart(ctx, source.id)).tags.map(tag => tag.key)).toEqual([key,extra]);
  await withdrawChart(ctx, owner, both.id, both.revision);
  expect(await suggestPublicChartTags(ctx, key)).toEqual([{ key, label: key, count: 2 }]);
  expect((await relatedPublicCharts(ctx, source.id)).map(chart => chart.id)).toEqual([one.id]);
  await expect(suggestPublicChartTags(ctx, "😀".repeat(21))).rejects.toMatchObject({ status: 400 });
});
test("retaining a deleted author's work removes unpublished metadata and version notes", async () => {
  const { publishChart, getPublicChart } = await import("./publication"), { updateChart } = await import("./service");
  const { requestDeletion, purgeUser } = await import("../services/user-deletion"), { createDeletionHandlers } = await import("../storage/deletion");
  const { user } = await import("../db/schema");
  const ctx = fixture.ctx, owner = await readyOwner(ctx);
  let chart = await createChart(ctx, owner, (await chartFile(owner)).file.id);
  chart = await updateChart(ctx, owner, chart.id, { expectedRevision: chart.revision, description: "Public information", credits: "Public credits", tags: ["public"], releaseNote: { versionId: chart.currentVersionId, text: "Public note" } });
  chart = await publishChart(ctx, owner, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  chart = await updateChart(ctx, owner, chart.id, { expectedRevision: chart.revision, description: "Private secret", credits: "Private credits", tags: ["private"], releaseNote: { versionId: chart.currentVersionId, text: "Private note" } });
  const deps = { db: ctx.db, boss: ctx.boss, handlers: createDeletionHandlers(ctx) };
  await requestDeletion(deps, owner, { deleteContent: false });
  await ctx.db.update(user).set({ deletionPurgeAt: new Date(0) }).where(eq(user.id, owner)); await purgeUser(deps, owner);
  expect(await getPublicChart(ctx, chart.publicId!)).toMatchObject({ author: null, description: "Public information", credits: "Public credits", releaseNote: "Public note" });
  const [retained] = await ctx.db.select().from(charts).where(eq(charts.id, chart.id));
  const [version] = await ctx.db.select().from(chartVersions).where(eq(chartVersions.id, chart.currentVersionId));
  expect(retained).toMatchObject({ ownerId: null, description: "Public information", credits: "Public credits", tags: [{ key: "public", label: "public" }] });
  expect(version.releaseNote).toBe("Public note");
});

test("current-version comments preserve lawful replies and hide stale targets from notifications", async () => {
  const { publishChart, withdrawChart } = await import("./publication");
  const { createChartMessage, listChartDiscussion, editMessage } = await import("../discussions/messages");
  const { moderate } = await import("../discussions/moderation");
  const { dispatchDiscussionOutbox, listNotifications } = await import("../discussions/notifications");
  const a = await readyOwner(fixture.ctx), b = await readyOwner(fixture.ctx), c = await readyOwner(fixture.ctx);
  let chart = await createChart(fixture.ctx, a, (await chartFile(a, { title: "Discussion chart" })).file.id);
  chart = await publishChart(fixture.ctx, a, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const input = { idempotencyKey: crypto.randomUUID(), versionId: chart.currentVersionId, body: "A root comment", difficulty: 4, timestampMs: 200 };
  const root = await createChartMessage(fixture.ctx, b, chart.publicId!, input);
  expect(root).toMatchObject({ body: input.body, difficulty: 4, timestampMs: 200, locatable: true });
  expect((await createChartMessage(fixture.ctx, b, chart.publicId!, input)).id).toBe(root.id);
  const reply = await createChartMessage(fixture.ctx, c, chart.publicId!, { idempotencyKey: crypto.randomUUID(), versionId: chart.currentVersionId, body: "A reply", rootId: root.id, replyToId: root.id, timestampMs: 300 });
  expect(reply).toMatchObject({ rootId: root.id, difficulty: 4, timestampMs: 300 });
  await expect(editMessage(fixture.ctx, b, root.id, { expectedRevision: root.revision, body: input.body, difficulty: null, timestampMs: null })).rejects.toMatchObject({ status: 409 });
  await dispatchDiscussionOutbox(fixture.ctx);
  expect((await listNotifications(fixture.ctx, a, {})).items.some(x => x.kind === "chart_comment" && x.message?.id === root.id)).toBe(true);
  expect((await listNotifications(fixture.ctx, b, {})).items.some(x => x.kind === "direct_reply" && x.message?.id === reply.id)).toBe(true);
  await moderate(fixture.ctx, a, { message: root.id }, { expectedRevision: root.revision, action: "hide", reason: "Review", publicReason: "Hidden root" });
  const hiddenRoot = (await listChartDiscussion(fixture.ctx, chart.publicId!, { versionId: chart.currentVersionId })).items.find(x => x.id === root.id);
  expect(hiddenRoot).toMatchObject({ state: "unavailable", body: null, author: null });
  expect(hiddenRoot?.replies?.map(x => x.id)).toContain(reply.id);
  expect((await listNotifications(fixture.ctx, a, {})).items.find(x => x.message?.id === root.id)).toBeUndefined();
  chart = await withdrawChart(fixture.ctx, a, chart.id, chart.revision);
  await expect(listChartDiscussion(fixture.ctx, chart.publicId!, { versionId: chart.currentVersionId })).rejects.toMatchObject({ status: 404 });
  expect(await createChartMessage(fixture.ctx, b, chart.publicId!, input)).toMatchObject({ id: root.id, body: null, author: null, timestampMs: null });
});

test("file-version publication switches close old comments and numeric forum references remain current", async () => {
  const { publishChart, relatedPublicCharts } = await import("./publication");
  const { appendChartVersion } = await import("./service");
  const { createChartMessage, listChartDiscussion } = await import("../discussions/messages");
  const { createTopic, listTopics } = await import("../discussions/forum");
  const { getFeatured, setFeatured } = await import("../community/site");
  const a = await readyOwner(fixture.ctx), b = await readyOwner(fixture.ctx), c = await readyOwner(fixture.ctx);
  let chart = await createChart(fixture.ctx, a, (await chartFile(a, { title: "Linked chart" })).file.id);
  chart = await publishChart(fixture.ctx, a, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  const input = { idempotencyKey: crypto.randomUUID(), versionId: chart.currentVersionId, body: "Old version" };
  const comment = await createChartMessage(fixture.ctx, b, chart.publicId!, input);
  const topic = await createTopic(fixture.ctx, c, { idempotencyKey: crypto.randomUUID(), boardId: "creation", title: "Linked public chart", body: "Discuss", chartIds: [chart.publicId!] });
  expect((await listTopics(fixture.ctx, { chart: chart.publicId! })).items.some(x => x.id === topic.id)).toBe(true);
  expect((await listChartDiscussion(fixture.ctx, chart.publicId!, { versionId: chart.currentVersionId })).relatedTopics.some(x => x.id === topic.id)).toBe(true);
  const featured = await getFeatured(fixture.ctx, true);
  await setFeatured(fixture.ctx, a, { expectedRevision: featured.revision, ids: [chart.publicId!] });
  expect((await getFeatured(fixture.ctx)).items.map(x => x.id)).toEqual([chart.id]);
  const oldVersion = chart.currentVersionId;
  chart = await appendChartVersion(fixture.ctx, a, chart.id, { fileId: (await chartFile(a, { title: "Replacement file" })).file.id, expectedRevision: chart.revision });
  chart = await publishChart(fixture.ctx, a, chart.id, { expectedRevision: chart.revision, versionId: chart.currentVersionId, confirmOriginalArchive: true });
  expect((await listChartDiscussion(fixture.ctx, chart.publicId!, { versionId: chart.currentVersionId })).items).toHaveLength(0);
  await expect(listChartDiscussion(fixture.ctx, chart.publicId!, { versionId: oldVersion })).rejects.toMatchObject({ status: 409 });
  expect((await createChartMessage(fixture.ctx, b, chart.publicId!, input)).id).toBe(comment.id);
  expect((await createChartMessage(fixture.ctx, b, chart.publicId!, input)).body).toBeNull();
  expect(await relatedPublicCharts(fixture.ctx, chart.publicId!)).toEqual([]);
});

test("aliases remain private until explicit v2 publication and same-version updates preserve identity", async()=>{
 const {updateChart}=await import('./service');const {publishChart,getPublicChart,withdrawChart}=await import('./publication');
 const owner=await readyOwner(fixture.ctx);let c=await createChart(fixture.ctx,owner,(await chartFile(owner,{title:'Alias lifecycle'})).file.id);
 c=await publishChart(fixture.ctx,owner,c.id,{expectedRevision:c.revision,versionId:c.currentVersionId,confirmOriginalArchive:true});
 const version=c.currentVersionId,number=c.publicId,old=c.publication!;
 c=await updateChart(fixture.ctx,owner,c.id,{expectedRevision:c.revision,aliases:[' ＡＢＣ ','日本語']});
 expect((await getPublicChart(fixture.ctx,number!)).aliases).toEqual([]);
 c=await publishChart(fixture.ctx,owner,c.id,{expectedRevision:c.revision,versionId:version,confirmOriginalArchive:true});
 expect((await getPublicChart(fixture.ctx,number!)).aliases).toEqual(['ＡＢＣ','日本語']);
 expect(c.currentVersionId).toBe(version);expect(c.publicId).toBe(number);expect(c.publication?.publishedAt).toBe(old.publishedAt);
 await withdrawChart(fixture.ctx,owner,c.id,c.revision);
 await expect(getPublicChart(fixture.ctx,number!)).rejects.toMatchObject({status:404});
});

test('live discovery matches aliases, same-slot dimensions and removes corrupted or withdrawn candidates before counts',async()=>{
 const {updateChart}=await import('./service');const {publishChart,withdrawChart}=await import('./publication');
 const {searchPublic,suggestPublic}=await import('../discovery/search');const {parseDiscoveryInput}=await import('@/shared/discovery-search');
 const owner=await readyOwner(fixture.ctx);let c=await createChart(fixture.ctx,owner,(await chartFile(owner,{title:'Discovery controlled source',designer:'OneSlot'})).file.id);
 const token=`Alias${crypto.randomUUID()}`;c=await updateChart(fixture.ctx,owner,c.id,{expectedRevision:c.revision,aliases:[token]});
 const search=(extra:Record<string,string>={})=>searchPublic(fixture.ctx,parseDiscoveryInput(new URLSearchParams({q:token,type:'charts',...extra})));
 expect((await search()).groups.charts.total).toBe(0);
 c=await publishChart(fixture.ctx,owner,c.id,{expectedRevision:c.revision,versionId:c.currentVersionId,confirmOriginalArchive:true});
 expect((await search()).groups.charts.items[0]?.reason?.kind).toBe('alias');
 expect((await search({difficulty:'4',designer:'oneslot',preview:'1'})).groups.charts.total).toBe(1);
 expect((await search({difficulty:'6',designer:'oneslot'})).groups.charts.total).toBe(0);
 expect((await search({levels:'["78"]'})).groups.charts.total).toBe(0);
 expect((await suggestPublic(fixture.ctx,token)).map(h=>h.publicId)).toEqual([c.publicId!]);
 const [v]=await fixture.ctx.db.select().from(chartVersions).where(eq(chartVersions.id,c.currentVersionId));
 const [d]=await fixture.ctx.db.select().from(blobDerivatives).where(eq(blobDerivatives.id,v.previewDerivativeId!));
 const [o]=await fixture.ctx.db.select().from(derivedObjects).where(eq(derivedObjects.id,d.derivedObjectId!));
 for(const invalid of [
   {mime:'application/octet-stream',properties:o.properties},
   {mime:o.mime,properties:{chartPreview:{...o.properties.chartPreview as object,unknown:true}}},
 ]){
   await fixture.ctx.db.update(derivedObjects).set(invalid).where(eq(derivedObjects.id,o.id));
   const hidden=await search();
   expect(hidden.groups.charts.total).toBe(0);
   expect(hidden.facets).toEqual({tags:[],levels:[],designers:[]});
   expect(await suggestPublic(fixture.ctx,token)).toEqual([]);
 }
 await fixture.ctx.db.update(derivedObjects).set({mime:o.mime,properties:o.properties}).where(eq(derivedObjects.id,o.id));
 expect((await search()).groups.charts.total).toBe(1);
 await withdrawChart(fixture.ctx,owner,c.id,c.revision);expect((await search()).groups.charts.total).toBe(0);
});

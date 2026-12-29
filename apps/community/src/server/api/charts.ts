import { Hono, type Context } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { chartAssetResponse, resolveChartAsset } from "../charts/assets";
import { appendChartVersion, createChart, deleteChart, deleteChartVersion, getChart, listCharts, ownChart, updateChart } from "../charts/service";
import { chartVersions } from "../db/schema";
import { UUID_PATTERN } from "../uuid";
import { StorageError, StorageUnavailableError } from "../storage/errors";
import { publishBrowserDraft } from "../charts/cas-publish";
import { chartSha256, completeDirectChart, looseChartFileSchema, prepareDirectChart } from "../charts/direct-publish";
import { runStorageWork } from "../storage/runtime";
import { activeStorageMaintenance } from "../storage/maintenance";
import { createStorageGate } from "../storage/gate";

import { listWorkbench, sourceBinding, versionFingerprint } from "../charts/workbench";
import { publishChart, resolvePublicChartAsset, withdrawChart } from "../charts/publication";
const expected = z.number().int().min(1).max(2147483647);
const create = z.object({ fileId: z.string() }).strict();
const append = create.extend({ expectedRevision: expected }).strict();
const remove = z.object({ expectedRevision: expected }).strict();
const publishGate = createStorageGate({ limit: 2 });
const browserPublishInput = z.object({
  draftId: z.uuid(), title: z.string().max(240), artist: z.string().max(240).optional(),
  description: z.string().max(4000).optional(), credits: z.string().max(2000).optional(),
  tags: z.array(z.string()).max(64).optional(), aliases: z.array(z.string()).max(64).optional(),
  releaseNote: z.string().max(2000).optional(), chartId: z.uuid().optional(), expectedRevision: expected.optional(),
}).strict().refine(input => Boolean(input.chartId) === (input.expectedRevision !== undefined));

const directPrepare = z.object({
  input: browserPublishInput,
  archiveSha256: chartSha256,
  files: z.array(looseChartFileSchema).min(1).max(128),
}).strict();
const directComplete = z.object({ sessionId: z.uuid() }).strict();
const prepareGate = createStorageGate({ limit: 4 });
const completeGate = createStorageGate({ limit: 2 });

// Never wait inside the tracker or a transaction: the snapshot needs every
// writer to drain. The client retains the exact request and retries this step.
async function publicationStep<T>(c: Context<AppEnv>, run: () => Promise<T>, gate?: ReturnType<typeof createStorageGate>) {
  const release = gate?.acquire();
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof StorageError) || error.status !== 503) throw error;
    if (error.code !== "STORAGE_MAINTENANCE") {
      // A snapshot can take the exclusive lock between admission and commit.
      // Ordinary contention and object-store outages are not backup waits.
      if (error.code !== "STORAGE_BUSY") throw error;
      const lease = await storage(c).db.execute(sql`select 1 where ${activeStorageMaintenance}`);
      if (!lease.rows.length) throw error;
    }
    c.header("Retry-After", "3");
    return c.json({ mode: "waiting", reason: "STORAGE_MAINTENANCE" } as const, 202);
  } finally {
    release?.();
  }
}

const patch = z.object({ expectedRevision: expected, title: z.string().optional(), artist: z.string().optional(),
  description: z.string().optional(), credits: z.string().optional(), tags: z.array(z.string()).max(64).optional(), aliases: z.array(z.string()).max(64).optional(),
  releaseNote: z.object({ versionId: z.string(), text: z.string() }).strict().optional(), currentVersionId: z.string().optional() }).strict();
function storage(c: Context<AppEnv>) {
  const ctx = c.get("services").storage;
  if (!ctx) throw new StorageUnavailableError();
  return ctx;
}
function chartPublisher(c: Context<AppEnv>) {
  const actor = currentAuth(c).user.id;
  if (c.req.header("x-astrodx-actor") !== actor) throw new HTTPException(403);
  return actor;
}
function requireLegacyChartWrites(ctx: ReturnType<typeof storage>) {
  if (ctx.publicCas) throw new HTTPException(410);
  return ctx;
}
async function body<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<T> {
  let value: unknown;
  try { value = await c.req.json(); } catch { throw new HTTPException(400, { message: "Invalid chart request" }); }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HTTPException(400, { message: "Invalid chart request" });
  return parsed.data;
}
export const chartRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header("cache-control", "private, no-store");
    c.header("x-content-type-options", "nosniff");
    c.header("x-robots-tag", "noindex, nofollow");
    currentAuth(c);
    await next();
  })
  .get("/workbench", async c => c.json(await listWorkbench(storage(c),currentAuth(c).user.id,{q:c.req.query("q"),status:c.req.query("status"),cursor:c.req.query("cursor"),changed:c.req.query("changed")==="1",warnings:c.req.query("warnings")==="1",pending:c.req.query("pending")==="1"})))
  .get("/bindings/:fileId", async c => c.json(await sourceBinding(storage(c),currentAuth(c).user.id,c.req.param("fileId"))))
  .get("/:id/versions/:versionId/fingerprint", async c => c.json(await versionFingerprint(storage(c),currentAuth(c).user.id,c.req.param("id"),c.req.param("versionId"))))
  .put("/:id/publication", async c => {
    const ctx = storage(c), owner = currentAuth(c).user.id, id = c.req.param("id");
    const input = await body(c, z.object({ expectedRevision: expected, versionId: z.string(), confirmOriginalArchive: z.literal(true) }).strict());
    return publicationStep(c, async () => c.json(await runStorageWork(ctx, () => publishChart(ctx, owner, id, input))));
  })
  .delete("/:id/publication", async c => c.json(await withdrawChart(
    storage(c), currentAuth(c).user.id, c.req.param("id"), (await body(c, remove)).expectedRevision,
  )))
  .post("/publish/prepare", bodyLimit({ maxSize: 64 * 1024 }), async c => {
    const owner = chartPublisher(c), ctx = storage(c);
    const input = await body(c, directPrepare);
    return publicationStep(c, async () => {
      const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(90_000)]);
      return c.json(await runStorageWork(ctx, () => prepareDirectChart(ctx, owner, input, signal)));
    }, prepareGate);
  })
  .post("/publish/complete", bodyLimit({ maxSize: 1024 }), async c => {
    const owner = chartPublisher(c), ctx = storage(c);
    const { sessionId } = await body(c, directComplete);
    return publicationStep(c, async () => {
      return c.json(await runStorageWork(ctx, () => completeDirectChart(ctx, owner, sessionId, c.req.raw.signal)), 201);
    }, completeGate);
  })
  .post("/publish", bodyLimit({ maxSize: 64 * 1024 * 1024 + 64 * 1024 }), async c => {
    const actor = chartPublisher(c);
    const ctx = storage(c);
    if (!ctx.publicCas) throw new StorageUnavailableError();
    if (ctx.publicCas.direct) throw new HTTPException(410, { message: "Reload the chart editor to publish directly" });
    if (!c.req.header("content-type")?.toLowerCase().startsWith("multipart/form-data;"))
      throw new HTTPException(415);
    const release = publishGate.acquire();
    try {
      let form: FormData;
      try { form = await c.req.formData(); }
      catch { throw new HTTPException(400, { message: "Invalid chart form" }); }
      const files = form.getAll("archive"), inputs = form.getAll("input");
      if (files.length !== 1 || !(files[0] instanceof File) || inputs.length !== 1 || typeof inputs[0] !== "string")
        throw new HTTPException(400, { message: "Invalid chart form" });
      let input: unknown;
      try { input = JSON.parse(inputs[0]); }
      catch { throw new HTTPException(400, { message: "Invalid chart metadata" }); }
      const parsed = browserPublishInput.safeParse(input);
      if (!parsed.success) throw new HTTPException(400, { message: "Invalid chart metadata" });
      const archive = files[0];
      const publishInput = parsed.data;
      return c.json(await runStorageWork(ctx, () => publishBrowserDraft(ctx, actor, publishInput, archive, c.req.raw.signal)), 201);
    } finally {
      release();
    }
  })
  .post("/", async c => c.json(await createChart(requireLegacyChartWrites(storage(c)), currentAuth(c).user.id, (await body(c, create)).fileId), 201))
  .get("/", async c => {
    const raw = c.req.query("limit");
    return c.json(await listCharts(storage(c), currentAuth(c).user.id,
      { q: c.req.query("q"), status: c.req.query("status"), cursor: c.req.query("cursor"), ...(raw !== undefined ? { limit: Number(raw) } : {}) }));
  })
  .get("/:id", async c => c.json(await getChart(storage(c), currentAuth(c).user.id, c.req.param("id"))))
  .patch("/:id", async c => {
    const ctx = storage(c), input = await body(c, patch);
    if (ctx.publicCas && (input.releaseNote !== undefined || input.currentVersionId !== undefined))
      throw new HTTPException(410);
    return c.json(await updateChart(ctx, currentAuth(c).user.id, c.req.param("id"), input));
  })
  .post("/:id/versions", async c => c.json(await appendChartVersion(requireLegacyChartWrites(storage(c)), currentAuth(c).user.id, c.req.param("id"), await body(c, append)), 201))
  .delete("/:id", async c => {
    await deleteChart(storage(c), currentAuth(c).user.id, c.req.param("id"), (await body(c, remove)).expectedRevision);
    return c.body(null, 204);
  })
  .delete("/:id/versions/:versionId", async c => {
    await deleteChartVersion(requireLegacyChartWrites(storage(c)), currentAuth(c).user.id, c.req.param("id"), c.req.param("versionId"), (await body(c, remove)).expectedRevision);
    return c.body(null, 204);
  })
  .on(["GET", "HEAD"], "/:id/versions/:versionId/assets/:role", async c => {
    const ctx = storage(c);
    const ownerId = currentAuth(c).user.id;
    const id = c.req.param("id"), versionId = c.req.param("versionId"), role = c.req.param("role");
    if (ctx.publicCas && UUID_PATTERN.test(versionId)) {
      const chart = await ownChart(ctx.db, ownerId, id);
      const [version] = await ctx.db.select({ manifest: chartVersions.casManifest }).from(chartVersions)
        .where(and(eq(chartVersions.chartId, chart.id), eq(chartVersions.id, versionId)));
      if (version?.manifest) {
        const asset = await resolvePublicChartAsset(ctx, id, versionId, role);
        if ("cdnUrl" in asset) return c.redirect(asset.cdnUrl, 307);
      }
    }
    const asset = await resolveChartAsset(ctx, ownerId, id, versionId, role);
    return chartAssetResponse(ctx, asset, c.req.raw, c.req.raw.signal);
  });

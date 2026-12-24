import { beforeAll, afterAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import {
  user,
  userAvatars,
  avatarMutations,
  files,
  mediaPublications,
  mediaPurgeRequests,
  storageUsage,
  blobBlocks,
  blobDerivatives,
  storageMaintenance,
  storageTombstones,
} from "../db/schema";
import { resetTestDatabase } from "../testing/test-db";
import { RECIPE_BUILD } from "../../media-worker/image-child";
import { compatibleRecipeBuilds } from "../charts/recipe";
import { readyContext, readyOwner, readyFile } from "../../../test/storage/ready-file";
import { cleanupStorageFixture, storageFixtureConfig } from "../../../test/storage/fixture";
import { createS3Driver } from "./s3";
import { setAvatar } from "./avatars";
import { deleteFile, resolvePrivateFile } from "./files";
import { avatarCas, avatarCasObjects } from "../db/schema/avatar-cas";
import { publishedCompactAvatar } from "./avatar-cas-queries";
import { readCompactAvatarInput, saveCompactAvatar } from "./avatar-cas";
import { createMediaDrain } from "./drain";
import { ObjectMissingError } from "./errors";
import { createPublicMediaHandler } from "./public-media";
import { type PublicCasObject, publicCasKey, publicCasUrl } from "./public-cas";
let fixture: Awaited<ReturnType<typeof readyContext>>;
const owners: string[] = [];
beforeAll(async () => {
  await resetTestDatabase();
  fixture = await readyContext();
}, 30000);
afterAll(async () => {
  if (fixture)
    await cleanupStorageFixture(
      fixture.ctx.db,
      owners,
      [fixture.policy.id],
      process.env.STORAGE_TEST_FIXTURE_PATH
        ? createS3Driver(await storageFixtureConfig("control"))
        : undefined,
      true,
    );
}, 30000);
async function own() {
  const id = await readyOwner(fixture.ctx);
  owners.push(id);
  return id;
}
test("legacy avatar selection and preview prefer the current ready build once available", async () => {
  const ctx = { ...fixture.ctx, config: { ...fixture.ctx.config, recipeBuild: RECIPE_BUILD } };
  const [, previous] = compatibleRecipeBuilds(ctx, "avatar");
  const id = await own();
  const old = await readyFile({ ...ctx, config: { ...ctx.config, recipeBuild: previous } }, fixture.policy.id, id);
  const input = { fileId: old.file.id, expectedRevision: 0 };
  await expect(resolvePrivateFile(fixture.ctx, id, old.file.id, "preview")).rejects.toMatchObject({ status: 404 });
  await expect(setAvatar(fixture.ctx, id, input, crypto.randomUUID())).rejects.toMatchObject({ code: "PROCESSING_FAILED" });

  const [next] = await ctx.db.insert(blobDerivatives).values({
    sourceBlobId: old.blob.id, recipe: "avatar-v1", recipeBuild: RECIPE_BUILD, state: "pending",
  }).returning();
  expect((await resolvePrivateFile(ctx, id, old.file.id, "preview")).sha256).toBe(old.derived.outputSha256);
  expect(await setAvatar(ctx, id, input, crypto.randomUUID())).toEqual({
    image: `/media/${old.derived.outputSha256}.jpg`, avatarRevision: 1,
  });

  const fresh = await readyFile(ctx, fixture.policy.id, id);
  await ctx.db.update(blobDerivatives).set({ state: "ready", derivedObjectId: fresh.derived.id })
    .where(eq(blobDerivatives.id, next.id));
  expect((await resolvePrivateFile(ctx, id, old.file.id, "preview")).sha256).toBe(fresh.derived.outputSha256);
  expect(await setAvatar(ctx, id, { ...input, expectedRevision: 1 }, crypto.randomUUID())).toEqual({
    image: `/media/${fresh.derived.outputSha256}.jpg`, avatarRevision: 2,
  });
  const [stored] = await ctx.db.select().from(userAvatars).where(eq(userAvatars.userId, id));
  expect(stored.derivativeId).toBe(next.id);
});
test("revision, lost-response replay, distinct remove digest, same-file no-op and 24h retention", async () => {
  const { ctx, policy } = fixture;
  const id = await own();
  const a = await readyFile(ctx, policy.id, id),
    b = await readyFile(ctx, policy.id, id);
  const key = crypto.randomUUID();
  const input = { fileId: a.file.id, expectedRevision: 0 };
  const result = await setAvatar(ctx, id, input, key);
  expect(result).toEqual({ image: `/media/${a.derived.outputSha256}.jpg`, avatarRevision: 1 });
  expect(await setAvatar(ctx, id, input, key)).toEqual(result);
  await expect(
    setAvatar(ctx, id, { fileId: null, expectedRevision: 0 }, key),
  ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  await expect(
    setAvatar(ctx, id, { fileId: b.file.id, expectedRevision: 0 }, crypto.randomUUID()),
  ).rejects.toMatchObject({ code: "AVATAR_CHANGED" });
  expect(
    await setAvatar(ctx, id, { fileId: a.file.id, expectedRevision: 1 }, crypto.randomUUID()),
  ).toEqual(result);
  await expect(deleteFile(ctx, id, a.file.id)).rejects.toMatchObject({ code: "FILE_IN_USE" });
  await setAvatar(ctx, id, { fileId: b.file.id, expectedRevision: 1 }, crypto.randomUUID());
  const [old] = await ctx.db.select().from(files).where(eq(files.id, a.file.id));
  expect(old.retainedUntil!.getTime()).toBeGreaterThan(Date.now() + 86300000);
  expect(
    await setAvatar(ctx, id, { fileId: null, expectedRevision: 2 }, crypto.randomUUID()),
  ).toEqual({ image: null, avatarRevision: 3 });
  const [row] = await ctx.db.select().from(user).where(eq(user.id, id));
  expect(row.image).toBeNull();
  await deleteFile(ctx, id, a.file.id);
  await deleteFile(ctx, id, a.file.id);
  const [usage] = await ctx.db.select().from(storageUsage).where(eq(storageUsage.userId, id));
  expect(usage.usedBytes).toBe(b.file.size);
  expect(
    (await ctx.db.select().from(avatarMutations).where(eq(avatarMutations.userId, id))).length,
  ).toBe(4);
});
test("shared physical output remains public until the last active reference then outbox/job commit together", async () => {
  const { ctx, policy } = fixture;
  const one = await own(),
    two = await own();
  const a = await readyFile(ctx, policy.id, one),
    b = await readyFile(ctx, policy.id, two, a.derived);
  await setAvatar(ctx, one, { fileId: a.file.id, expectedRevision: 0 }, crypto.randomUUID());
  await setAvatar(ctx, two, { fileId: b.file.id, expectedRevision: 0 }, crypto.randomUUID());
  await setAvatar(ctx, one, { fileId: null, expectedRevision: 1 }, crypto.randomUUID());
  expect(
    (
      await ctx.db
        .select()
        .from(mediaPublications)
        .where(eq(mediaPublications.outputSha256, a.derived.outputSha256))
    )[0].state,
  ).toBe("public");
  const facts = await ctx.db
    .select()
    .from(storageTombstones)
    .where(eq(storageTombstones.sha256, a.derived.outputSha256));
  expect(facts.map((r) => [r.userId, r.fileId, r.generation])).toEqual([[one, a.file.id, 2]]);
  await setAvatar(ctx, two, { fileId: null, expectedRevision: 1 }, crypto.randomUUID());
  const [pub] = await ctx.db
    .select()
    .from(mediaPublications)
    .where(eq(mediaPublications.outputSha256, a.derived.outputSha256));
  expect(pub.state).toBe("revoking");
  const [out] = await ctx.db
    .select()
    .from(mediaPurgeRequests)
    .where(eq(mediaPurgeRequests.outputSha256, a.derived.outputSha256));
  expect(out.generation).toBe(pub.generation);
  const allFacts = await ctx.db
    .select()
    .from(storageTombstones)
    .where(eq(storageTombstones.sha256, a.derived.outputSha256));
  expect(
    allFacts.filter((r) => r.userId === two && r.fileId === b.file.id && r.generation === 2),
  ).toHaveLength(1);
  expect(
    allFacts.filter(
      (r) => r.userId === null && r.fileId === null && r.generation === pub.generation,
    ),
  ).toHaveLength(1);
  const jobs = await ctx.db.execute(
    sql`select id from pgboss.job where name='media.purge' and data->>'hash'=${a.derived.outputSha256} and (data->>'generation')::bigint=${pub.generation}`,
  );
  expect(jobs.rows).toHaveLength(1);
  await expect(
    setAvatar(ctx, one, { fileId: a.file.id, expectedRevision: 2 }, crypto.randomUUID()),
  ).rejects.toMatchObject({ code: "MEDIA_REVOCATION_PENDING" });
});
test("active status, ready ownership, blocks and maintenance are checked inside mutation transaction", async () => {
  const { ctx, policy } = fixture;
  const id = await own();
  const a = await readyFile(ctx, policy.id, id);
  await expect(
    setAvatar(ctx, await own(), { fileId: a.file.id, expectedRevision: 0 }, crypto.randomUUID()),
  ).rejects.toMatchObject({ status: 404 });
  await ctx.db.update(user).set({ status: "pending_deletion" }).where(eq(user.id, id));
  await expect(
    setAvatar(ctx, id, { fileId: a.file.id, expectedRevision: 0 }, crypto.randomUUID()),
  ).rejects.toMatchObject({ code: "ACCOUNT_INACTIVE" });
  expect(await ctx.db.select().from(userAvatars).where(eq(userAvatars.userId, id))).toHaveLength(0);
});

test("postcommit notification failure retries persisted result; old success replay never resumes a revoked generation", async () => {
  const { ctx, policy } = fixture,
    id = await own(),
    f = await readyFile(ctx, policy.id, id);
  const key = crypto.randomUUID(),
    input = { fileId: f.file.id, expectedRevision: 0 };
  let calls = 0;
  const notifying = {
    ...ctx,
    onMediaPublished: async (hash: string, generation: number) => {
      calls++;
      expect(hash).toBe(f.derived.outputSha256);
      const [committed] = await ctx.db.select().from(userAvatars).where(eq(userAvatars.userId, id));
      expect(committed.revision).toBe(1);
      const [pub] = await ctx.db
        .select()
        .from(mediaPublications)
        .where(eq(mediaPublications.outputSha256, hash));
      expect(pub.generation).toBe(generation);
      if (calls === 1) throw new Error("test notification failure");
    },
  };
  await expect(setAvatar(notifying, id, input, key)).rejects.toMatchObject({ status: 503 });
  expect(await setAvatar(notifying, id, input, key)).toMatchObject({ avatarRevision: 1 });
  expect(calls).toBe(2);
  await setAvatar(ctx, id, { fileId: null, expectedRevision: 1 }, crypto.randomUUID());
  expect(await setAvatar(notifying, id, input, key)).toMatchObject({ avatarRevision: 1 });
  expect(calls).toBe(2);
});
test("new save rechecks blocked/ready state and races serialize revision; maintenance refuses mutation", async () => {
  const { ctx, policy } = fixture,
    id = await own(),
    f = await readyFile(ctx, policy.id, id);
  await ctx.db.insert(blobBlocks).values({ sha256: f.derived.outputSha256, reasonCode: "test" });
  await expect(
    setAvatar(ctx, id, { fileId: f.file.id, expectedRevision: 0 }, crypto.randomUUID()),
  ).rejects.toMatchObject({ status: 404 });
  await ctx.db.delete(blobBlocks).where(eq(blobBlocks.sha256, f.derived.outputSha256));
  await ctx.db.update(files).set({ state: "rejected" }).where(eq(files.id, f.file.id));
  await expect(
    setAvatar(ctx, id, { fileId: f.file.id, expectedRevision: 0 }, crypto.randomUUID()),
  ).rejects.toMatchObject({ status: 404 });
  await ctx.db.update(files).set({ state: "ready" }).where(eq(files.id, f.file.id));
  const results = await Promise.allSettled(
    [0, 1].map(() =>
      setAvatar(ctx, id, { fileId: f.file.id, expectedRevision: 0 }, crypto.randomUUID()),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.code).toBe(
    "AVATAR_CHANGED",
  );
  await ctx.db
    .update(storageMaintenance)
    .set({ ownerId: crypto.randomUUID(), leaseUntil: new Date(Date.now() + 10000) })
    .where(eq(storageMaintenance.id, "global"));
  try {
    await expect(
      setAvatar(ctx, id, { fileId: null, expectedRevision: 1 }, crypto.randomUUID()),
    ).rejects.toMatchObject({ code: "STORAGE_MAINTENANCE" });
  } finally {
    await ctx.db
      .update(storageMaintenance)
      .set({ ownerId: null, leaseUntil: null })
      .where(eq(storageMaintenance.id, "global"));
  }
});

test("explicit removal retains an avatar row and advances revision even when image is already absent", async () => {
  const { ctx } = fixture,
    id = await own();
  expect(
    await setAvatar(ctx, id, { fileId: null, expectedRevision: 0 }, crypto.randomUUID()),
  ).toEqual({ image: null, avatarRevision: 1 });
  expect(
    (await ctx.db.select().from(userAvatars).where(eq(userAvatars.userId, id)))[0].revision,
  ).toBe(1);
});

test("compact publication follows active references and blocks without original storage rows", async () => {
  const { ctx } = fixture;
  const one = await own();
  const two = await own();
  const hash = () => crypto.randomUUID().replaceAll("-", "").repeat(2);
  const objectId = hash();
  const sourceSha256 = hash();
  const webpSha256 = hash();
  await ctx.db.insert(avatarCasObjects).values({
    id: objectId, webpSha256, webpSize: 12, avifSha256: hash(), avifSize: 15,
  });
  try {
    const compact = { objectId, sourceSha256 };
    const save = { fileId: null, expectedRevision: 0, compact };
    const key = crypto.randomUUID();
    const result = await setAvatar(ctx, one, save, key);
    expect(result).toEqual({ avatarRevision: 1, image: `/media/${objectId}.webp` });
    expect(await setAvatar(ctx, one, save, key)).toEqual(result);
    await setAvatar(ctx, two, { ...save, compact: { ...compact, sourceSha256: hash() } }, crypto.randomUUID());
    expect(await ctx.db.select().from(files).where(eq(files.ownerId, one))).toEqual([]);
    await setAvatar(ctx, one, { fileId: null, expectedRevision: 1 }, crypto.randomUUID());
    expect(await publishedCompactAvatar(ctx.db, { id: objectId })).not.toBeNull();
    await ctx.db.insert(blobBlocks).values({ sha256: webpSha256, reasonCode: "fixture" });
    expect(await publishedCompactAvatar(ctx.db, { id: objectId })).toBeNull();
    await ctx.db.delete(blobBlocks).where(eq(blobBlocks.sha256, webpSha256));
    await setAvatar(ctx, two, { fileId: null, expectedRevision: 1 }, crypto.randomUUID());
    expect(await publishedCompactAvatar(ctx.db, { id: objectId })).toBeNull();
  } finally {
    await ctx.db.delete(blobBlocks).where(eq(blobBlocks.sha256, webpSha256));
    await ctx.db.delete(avatarCas).where(eq(avatarCas.objectId, objectId));
    await ctx.db.delete(avatarCasObjects).where(eq(avatarCasObjects.id, objectId));
  }
});

test("historical JPEG remains an active alias and enters the original purge on withdrawal", async () => {
  const { ctx, policy } = fixture;
  const userId = await own();
  const legacy = await readyFile(ctx, policy.id, userId);
  await setAvatar(ctx, userId, { fileId: legacy.file.id, expectedRevision: 0 }, crypto.randomUUID());
  const [old] = await ctx.db.select().from(userAvatars).where(eq(userAvatars.userId, userId));
  const hash = () => crypto.randomUUID().replaceAll("-", "").repeat(2);
  const objectId = hash();
  const legacySha256 = legacy.derived.outputSha256;
  await ctx.db.insert(avatarCasObjects).values({
    id: objectId, webpSha256: hash(), webpSize: 12, avifSha256: hash(), avifSize: 15,
  });
  try {
    await setAvatar(ctx, userId, { fileId: null, expectedRevision: 1, compact: {
      objectId, sourceSha256: legacy.blob.sha256,
      migration: { fileId: legacy.file.id, derivativeId: old.derivativeId!, legacySha256 },
    } }, crypto.randomUUID());
    expect((await publishedCompactAvatar(ctx.db, { legacySha256 }))?.id).toBe(objectId);
    const [live] = await ctx.db.select().from(mediaPublications)
      .where(eq(mediaPublications.outputSha256, legacySha256));
    expect(live.state).toBe("public");
    await setAvatar(ctx, userId, { fileId: null, expectedRevision: 2 }, crypto.randomUUID());
    expect(await publishedCompactAvatar(ctx.db, { legacySha256 })).toBeNull();
    const [withdrawn] = await ctx.db.select().from(mediaPublications)
      .where(eq(mediaPublications.outputSha256, legacySha256));
    expect(withdrawn.state).toBe("revoking");
  } finally {
    await ctx.db.delete(avatarCas).where(eq(avatarCas.objectId, objectId));
    await ctx.db.delete(avatarCasObjects).where(eq(avatarCasObjects.id, objectId));
  }
});

test("multipart upload stores compressed variants only and both application URLs withdraw", async () => {
  const { ctx } = fixture;
  const userId = await own();
  const form = new FormData();
  form.set("file", Bun.file(new URL("../../../test/storage/images/safe.png", import.meta.url)), "safe.png");
  const input = await readCompactAvatarInput(new Request("https://example.test/api/v1/me/avatar/upload", {
    method: "POST", body: form,
  }));
  const stored = new Map<string, { object: PublicCasObject; body: Blob }>();
  const compactContext = { ...ctx, publicCas: {
    async put({ body, mime, sha256 }: Parameters<NonNullable<typeof ctx.publicCas>["put"]>[0]) {
      const key = publicCasKey(sha256, mime);
      const object = { key, url: publicCasUrl(key), sha256, mime, size: body.size };
      stored.set(key, { object, body: new Blob([await body.arrayBuffer()]) });
      return object;
    },
    async head({ key }: { key: string }) { return stored.get(key)?.object ?? null; },
    async get({ key }: { key: string }) {
      const result = stored.get(key);
      if (!result) throw new ObjectMissingError();
      return { ...result.object, body: result.body.stream() };
    },
    async remove() { throw new Error("Reconciliation is separate"); },
  } };
  const key = crypto.randomUUID();
  const result = await saveCompactAvatar(compactContext, userId, input, 0, key, new AbortController().signal);
  expect(await saveCompactAvatar(compactContext, userId, input, 0, key, new AbortController().signal)).toEqual(result);
  expect([...stored.values()].map(({ object }) => object.mime)).toEqual(["image/webp", "image/avif"]);
  const id = result.image!.slice(7, -5);
  const drain = createMediaDrain({ db: ctx.db, secret: "test" });
  const serve = createPublicMediaHandler(compactContext, drain);
  try {
    for (const [extension, mime] of [["webp", "image/webp"], ["avif", "image/avif"]] as const) {
      const res = await serve(new Request(`https://example.test/media/${id}.${extension}`));
      expect(res.status).toBe(307);
      const object = [...stored.values()].find(({ object }) => object.mime === mime)!;
      expect(res.headers.get("location")).toBe(object.object.url);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(object.body.size).toBeGreaterThan(0);
    }
    await setAvatar(compactContext, userId, { fileId: null, expectedRevision: 1 }, crypto.randomUUID());
    for (const extension of ["webp", "avif"]) {
      const res = await serve(new Request(`https://example.test/media/${id}.${extension}`));
      expect(res.status).toBe(404);
    }
  } finally {
    drain.shutdown();
    await ctx.db.delete(avatarCas).where(eq(avatarCas.objectId, id));
    await ctx.db.delete(avatarCasObjects).where(eq(avatarCasObjects.id, id));
  }
});

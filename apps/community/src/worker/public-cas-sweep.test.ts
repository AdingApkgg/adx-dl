import { expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { readyContext, readyOwner } from "../../test/storage/ready-file";
import { storageFixtureConfig } from "../../test/storage/fixture";
import { avatarCas, avatarCasObjects, charts, chartVersions } from "../server/db/schema";
import { resetTestDatabase } from "../server/testing/test-db";
import { publicCasKey, publicCasUrl, type PublicCasStore } from "../server/storage/public-cas";
import { sweepPublicCas } from "./public-cas-sweep";

test("keeps a shared chart and avatar object until the last reference and retries an interrupted cache purge", async () => {
  await resetTestDatabase();
  const { ctx } = await readyContext();
  const owner = await readyOwner(ctx);
  const webp = "a".repeat(64), avif = "b".repeat(64), pair = "c".repeat(64);
  const key = publicCasKey(webp, "image/webp");
  const config = await storageFixtureConfig("control");
  const removed: string[] = [];
  const purged: string[] = [];
  const unavailable = async () => { throw new Error("Unexpected object operation"); };
  const store: PublicCasStore = { put: unavailable, head: unavailable, get: unavailable,
    async remove({ key: removedKey }) { removed.push(removedKey); } };
  const db = ctx.db;
  const active = { ...ctx, config, publicCas: store };
  const signal = new AbortController().signal;
  const unclaim = () => db.execute(sql`update public_cas_objects set claimed_until=now()-interval '1 second',
    retry_after=now()-interval '1 second' where key=${key}`);
  const purge = async (_config: unknown, url: string) => { purged.push(url); };
  await db.insert(avatarCasObjects).values({ id: pair, webpSha256: webp, avifSha256: avif, webpSize: 5, avifSize: 5 });
  await db.insert(avatarCas).values({ userId: owner, objectId: pair, sourceSha256: pair });
  const [chart] = await db.insert(charts).values({ ownerId: owner, title: "shared" }).returning();
  const [version] = await db.insert(chartVersions).values({
    chartId: chart.id, ordinal: 1, maidataMd5Base64: "AAAAAAAAAAAAAAAAAAAAAA==",
    summary: {} as typeof chartVersions.$inferSelect.summary,
    casManifest: { format: 1, archiveSha256: pair, sourceSize: 50,
      files: [{ path: "cover.webp", key, sha256: webp, size: 5 }], preview: [] },
  }).returning();
  await db.execute(sql`insert into public_cas_objects (key,claimed_until) values (${key},now()+interval '10 minutes')`);
  await sweepPublicCas(active, signal, purge);
  expect(removed).toEqual([]);
  await unclaim();
  await sweepPublicCas(active, signal, purge);
  expect(removed).toEqual([]);
  await db.delete(avatarCas).where(eq(avatarCas.userId, owner));
  await unclaim();
  await sweepPublicCas(active, signal, purge);
  expect(removed).toEqual([]);
  await db.update(chartVersions).set({ deletedAt: new Date() }).where(eq(chartVersions.id, version.id));
  await unclaim();
  await sweepPublicCas(active, signal, async () => { throw new Error("Cloudflare unavailable"); });
  expect(removed).toEqual([key]);
  expect((await db.execute(sql`select key from public_cas_objects where key=${key}`)).rows).toHaveLength(1);
  await unclaim();
  await sweepPublicCas(active, signal, purge);
  expect(removed).toEqual([key, key]);
  expect(purged).toEqual([publicCasUrl(key)]);
  expect((await db.execute(sql`select key from public_cas_objects where key=${key}`)).rows).toHaveLength(0);
});

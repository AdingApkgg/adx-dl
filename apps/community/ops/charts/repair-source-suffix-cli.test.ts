import { beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { charts, chartVersions } from "../../src/server/db/schema";
import { resetTestDatabase, testDbHandle } from "../../src/server/testing/test-db";
import type { SourceSuffixRepairPlan, SourceSuffixSnapshot } from "./repair-source-suffix";
import { createSourceSuffixRepository } from "./repair-source-suffix-cli";

beforeAll(resetTestDatabase);

async function seed() {
  const { db } = testDbHandle();
  const hash = createHash("sha256").update(crypto.randomUUID()).digest("hex"), key = `${hash}.bin`;
  const [chart] = await db.insert(charts).values({ title: "Keep metadata", revision: 7, publicationSequence: 11 }).returning();
  const casManifest = { format: 1 as const, sourceSize: 2, archiveSha256: hash,
    files: [{ path: "extra.json", size: 1, sha256: hash, key }],
    preview: [{ role: "maidata" as const, size: 1, sha256: hash, key: `${hash}.txt`, mime: "text/plain; charset=utf-8" }] };
  const summary = { title: "Keep summary", artist: "Artist", maidataMd5Base64: `${"A".repeat(22)}==`, difficulties: [], warnings: [], audio: null, hasCover: false };
  const [version] = await db.insert(chartVersions).values({ chartId: chart.id, ordinal: 1, casManifest, summary, maidataMd5Base64: summary.maidataMd5Base64 }).returning();
  const before: SourceSuffixSnapshot = { chartId: chart.id, versionId: version.id, chartDeletedAt: null, versionDeletedAt: null, casManifest, summary };
  const after = structuredClone(before);
  after.casManifest!.files[0].key = `${hash}.json`;
  await db.execute(sql`insert into public_cas_objects(key,claimed_until,retry_after) values(${key},'2026-12-01T00:00:00Z','2026-12-02T00:00:00Z')`);
  const plan: SourceSuffixRepairPlan = { format: 1, before, after,
    copies: [{ sourceKey: key, sourcePath: "extra.json", key: `${hash}.json`, sha256: hash, size: 1, mime: "application/json" }], digests: [hash], planHash: "test" };
  return { db, key, chart, version, plan, async cleanup() {
    await db.delete(charts).where(eq(charts.id, chart.id));
    await db.execute(sql`delete from public_cas_objects where key=${key}`);
  } };
}

test("production suffix adapter pins old objects with the reference swap and preserves other metadata", async () => {
  const f = await seed();
  try {
    let backedUp = false;
    const repository = createSourceSuffixRepository(f.db, f.plan, async rows => {
      expect(rows).toHaveLength(1);
      expect(rows[0].key).toBe(f.key);
      expect(rows[0].retryAfter).not.toBe("infinity");
      backedUp = true;
    });
    await repository.withLockedVersion(f.plan.before, async tx => {
      expect(tx.snapshot).toEqual(f.plan.before);
      await tx.update({ casManifest: f.plan.after.casManifest!, summary: f.plan.after.summary });
    });
    expect(backedUp).toBe(true);
    expect((await f.db.execute(sql`select retry_after::text as value from public_cas_objects where key=${f.key}`)).rows[0]).toEqual({ value: "infinity" });
    const [chart] = await f.db.select().from(charts).where(eq(charts.id, f.chart.id));
    expect(chart).toEqual(f.chart);
    const [version] = await f.db.select().from(chartVersions).where(eq(chartVersions.id, f.version.id));
    expect(version).toEqual({ ...f.version, casManifest: f.plan.after.casManifest, summary: f.plan.after.summary });
  } finally { await f.cleanup(); }
});

test("production suffix adapter rolls back and preserves retention if its required backup fails", async () => {
  const f = await seed();
  try {
    const repository = createSourceSuffixRepository(f.db, f.plan, async () => { throw new Error("BACKUP_UNAVAILABLE"); });
    await expect(repository.withLockedVersion(f.plan.before, async tx => {
      await tx.update({ casManifest: f.plan.after.casManifest!, summary: f.plan.after.summary });
    })).rejects.toThrow("BACKUP_UNAVAILABLE");
    expect((await f.db.execute(sql`select retry_after::text as value from public_cas_objects where key=${f.key}`)).rows[0]).not.toEqual({ value: "infinity" });
    const [version] = await f.db.select().from(chartVersions).where(eq(chartVersions.id, f.version.id));
    expect(version).toEqual(f.version);
  } finally { await f.cleanup(); }
});

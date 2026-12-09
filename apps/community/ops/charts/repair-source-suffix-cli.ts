import { createHash } from "node:crypto";
import { lstat, mkdir, open, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { createDb, type Db } from "../../src/server/db/client";
import { charts, chartVersions } from "../../src/server/db/schema";
import { allowChartCasDigests } from "../../src/server/charts/cas-publish";
import { publicCasFromEnv, publicCasSourceKey } from "../../src/server/storage/public-cas";
import { withStorageTransaction } from "../../src/server/storage/transactions";
import { assertNormalStorageStartup } from "../backup/restore";
import { applySourceSuffixRepair, planSourceSuffixRepair, type SourceSuffixRepairPlan,
  type SourceSuffixRepairRepository, type SourceSuffixSnapshot } from "./repair-source-suffix";

type Retention = { key: string; claimedUntil: string; retryAfter: string };
type Batch = { format: 1; revision: string; plans: SourceSuffixRepairPlan[]; digest: string };
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fail(code: string): never { throw new Error(`SOURCE_SUFFIX_CLI_${code}`); }

/** The existing worker checks retry_after before deleting unreferenced keys. Keep the old
 * source objects indefinitely; retention and references commit together, or neither does. */
export function createSourceSuffixRepository(db: Db, plan: SourceSuffixRepairPlan,
  backupRetention: (rows: Retention[]) => Promise<void>): SourceSuffixRepairRepository {
  return { withLockedVersion(identity, run) {
    return withStorageTransaction(db, async tx => {
      const [chart] = await tx.select().from(charts).where(eq(charts.id, identity.chartId)).for("update");
      const [version] = chart ? await tx.select().from(chartVersions)
        .where(and(eq(chartVersions.id, identity.versionId), eq(chartVersions.chartId, chart.id))).for("update") : [];
      const snapshot: SourceSuffixSnapshot | null = chart && version ? {
        chartId: chart.id, versionId: version.id, chartDeletedAt: chart.deletedAt?.toISOString() ?? null,
        versionDeletedAt: version.deletedAt?.toISOString() ?? null, casManifest: version.casManifest, summary: version.summary,
      } : null;
      return run({ snapshot, async update(patch) {
        if (!snapshot || snapshot.chartDeletedAt || snapshot.versionDeletedAt || identity.chartId !== plan.before.chartId ||
          identity.versionId !== plan.before.versionId) fail("STALE");
        await allowChartCasDigests(tx, plan.digests);
        const keys = [...new Set(plan.copies.map(copy => copy.sourceKey))].sort();
        const rows = keys.length ? (await tx.execute<Retention>(sql`
          select key,claimed_until::text as "claimedUntil",retry_after::text as "retryAfter"
          from public_cas_objects where key in (${sql.join(keys.map(key => sql`${key}`), sql`, `)}) order by key for update`)).rows : [];
        // Required, fsynced backup happens before either a pin or a reference changes.
        await backupRetention(rows);
        for (const key of keys) await tx.execute(sql`
          insert into public_cas_objects(key,claimed_until,retry_after) values(${key},clock_timestamp(),'infinity'::timestamptz)
          on conflict(key) do update set retry_after='infinity'::timestamptz`);
        await tx.update(chartVersions).set(patch).where(and(eq(chartVersions.id, identity.versionId), eq(chartVersions.chartId, identity.chartId)));
      } });
    });
  } };
}

async function privateJson(path: string) {
  const info = await lstat(path);
  if (!info.isFile() || (info.mode & 0o777) !== 0o600 || info.size > 16 * 1024 * 1024 || info.uid !== process.getuid?.()) fail("FILE_NOT_PRIVATE");
  return readFile(path, "utf8");
}
async function durableJson(directory: string, name: string, value: unknown) {
  const path = join(directory, name), body = JSON.stringify(value) + "\n";
  let handle: Awaited<ReturnType<typeof open>>;
  try { handle = await open(path, "wx", 0o600); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (await privateJson(path) !== body) fail("BACKUP_CHANGED");
    return;
  }
  try { await handle.writeFile(body); await handle.sync(); } finally { await handle.close(); }
  const parent = await open(directory, "r");
  try { await parent.sync(); } finally { await parent.close(); }
}
async function privateDirectory(path: string) {
  if (path !== resolve(path)) fail("DIRECTORY_NOT_ABSOLUTE");
  await mkdir(path, { mode: 0o700 });
}

export async function sourceSuffixMain(args: string[]) {
  const [mode, directory, approval, ...extra] = args;
  if (!process.env.DATABASE_URL || !["plan", "apply"].includes(mode) || !directory || !approval || extra.length) fail("ARGUMENTS");
  await assertNormalStorageStartup();
  try { await privateDirectory(directory); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o777) !== 0o700 || info.uid !== process.getuid?.()) fail("DIRECTORY_NOT_PRIVATE");
  const { db, pool } = createDb(process.env.DATABASE_URL!);
  try {
    const store = publicCasFromEnv(process.env, db);
    if (!store) fail("STORE_REQUIRED");
    if (mode === "plan") {
      if (!/^[a-f0-9]{40}$/u.test(approval)) fail("REVISION_REQUIRED");
      const rows = (await db.execute<SourceSuffixSnapshot>(sql`
        select v.chart_id as "chartId",v.id as "versionId",null::text as "chartDeletedAt",null::text as "versionDeletedAt",
          v.cas_manifest as "casManifest",v.summary as summary
        from chart_versions v join charts c on c.id=v.chart_id
        where v.deleted_at is null and c.deleted_at is null and v.cas_manifest is not null order by v.id`)).rows;
      const plans: SourceSuffixRepairPlan[] = [];
      for (const snapshot of rows) {
        if (!snapshot.casManifest!.files.some(file => file.key === `${file.sha256}.bin` && publicCasSourceKey(file.sha256, file.path) !== file.key)) continue;
        const plan = await planSourceSuffixRepair(snapshot, { store, signal: AbortSignal.timeout(300_000) });
        if (plan) {
          await allowChartCasDigests(db, plan.digests);
          plans.push(plan);
          console.log(JSON.stringify({ status: "planned-version", versionId: snapshot.versionId, copies: plan.copies.length }));
        }
      }
      const payload = { format: 1 as const, revision: approval, plans };
      const batch: Batch = { ...payload, digest: sha(payload) };
      await durableJson(directory, "plan.json", batch);
      console.log(JSON.stringify({ status: "planned", digest: batch.digest, versions: plans.length,
        references: plans.reduce((count, plan) => count + plan.copies.length, 0),
        objects: new Set(plans.flatMap(plan => plan.copies.map(copy => copy.key))).size }));
      return;
    }
    const batch = JSON.parse(await privateJson(join(directory, "plan.json"))) as Batch;
    const { digest, ...payload } = batch;
    if (batch.format !== 1 || !/^[a-f0-9]{64}$/u.test(approval) || approval !== digest || sha(payload) !== digest) fail("APPROVAL_MISMATCH");
    for (const plan of batch.plans) {
      if (!/^[a-f0-9-]{36}$/u.test(plan.before.versionId)) fail("VERSION_ID");
      const prefix = plan.before.versionId;
      const repository = createSourceSuffixRepository(db, plan, rows => durableJson(directory, `${prefix}.retention-${sha(rows)}.json`, rows));
      const result = await applySourceSuffixRepair(plan, {
        store, repository, signal: AbortSignal.timeout(300_000), allowDigests: hashes => allowChartCasDigests(db, hashes),
        backup: value => durableJson(directory, `${prefix}.before.json`, value),
      });
      await durableJson(directory, `${prefix}.result.json`, { planHash: result.planHash, previous: result.previous, next: result.next });
      console.log(JSON.stringify({ status: result.status, versionId: plan.before.versionId, planHash: plan.planHash }));
    }
    console.log(JSON.stringify({ status: "complete", digest, versions: batch.plans.length }));
  } finally { await pool.end(); }
}

if (import.meta.main) void sourceSuffixMain(process.argv.slice(2)).catch(error => {
  const raw = error instanceof Error ? error.message : "";
  const code = /^(SOURCE_SUFFIX_[A-Z_]+|STORAGE_[A-Z_]+|HASH_BLOCKED)$/u.test(raw) ? raw : "SOURCE_SUFFIX_CLI_FAILED";
  console.error(JSON.stringify({ status: "failed", code }));
  process.exitCode = 1;
});

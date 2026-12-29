import { expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { user } from "../../src/server/db/schema";
import { createStorageIOTracker } from "../../src/server/storage/maintenance";
import { createS3Driver } from "../../src/server/storage/s3";
import { withStorageTransaction } from "../../src/server/storage/transactions";
import { resetTestDatabase, testDbHandle } from "../../src/server/testing/test-db";
import { createLogger } from "../../src/shared/log";
import { storageFixtureConfig } from "../../test/storage/fixture";
import { backupOriginals, fileDigest } from "./export";
import { initializeJournal } from "./journal";

test("slow public reads leave writes open and only the final snapshot determines the bundle", async () => {
  await resetTestDatabase();
  const { db } = testDbHandle();
  const root = await mkdtemp(join(tmpdir(), "backup-public-window-"));
  const fetcher = spyOn(globalThis, "fetch");
  const tracker = createStorageIOTracker();
  const reads: { key: string; paused: boolean }[] = [];
  const digest = (s: string) => createHash("sha256").update(s).digest("hex");
  const common = digest("common"), before = digest("before"), after = digest("after!");
  const lookup = new Map([[common + ".webp", "common"], [before + ".avif", "before"], [after + ".avif", "after!"]]);
  try {
    await db.insert(user).values({ id: "cas-window", name: "Test", email: "cas-window@placeholder.invalid" });
    for (const key of [before, after]) {
      await db.execute(sql`insert into avatar_cas_objects (id,webp_sha256,webp_size,avif_sha256,avif_size)
        values (${key},${common},6,${key},6)`);
    }
    await db.execute(sql`insert into avatar_cas (user_id,object_id,source_sha256) values ('cas-window',${before},${before})`);
    const config = await storageFixtureConfig("backup");
    const keyFile = join(root, "key");
    await writeFile(keyFile, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
    const journal = { directory: join(root, "journal"), keyFile, databaseUrl: process.env.TEST_DATABASE_URL! };
    await initializeJournal(journal);
    const repo = join(root, "repository"), bundle = join(root, "bundle");
    await mkdir(repo);
    fetcher.mockImplementation(Object.assign(async (input: RequestInfo | URL) => {
      const key = new URL(String(input)).pathname.split("/").at(-1)!;
      const body = lookup.get(key);
      if (!body) throw new Error("UNEXPECTED_OBJECT");
      const { paused } = tracker.status();
      reads.push({ key, paused });
      if (reads.length === 1) {
        expect(paused).toBe(false);
        // A reference is replaced while projected objects are being fetched.
        await withStorageTransaction(db, tx => tx.execute(sql`update avatar_cas set object_id=${after} where user_id='cas-window'`));
      }
      return new Response(body, { headers: { "content-type": key.endsWith(".webp") ? "image/webp" : "image/avif" } });
    }, { preconnect: fetch.preconnect }));
    const manifest = await backupOriginals({
      db, config, driver: createS3Driver(config), log: createLogger(() => {}),
      boss: async () => { throw new Error("Unexpected queue"); },
    }, {
      databaseUrl: journal.databaseUrl, umamiDatabaseUrl: journal.databaseUrl,
      stagingDirectory: join(root, "stage"), bundleDirectory: bundle, repositoryDirectory: repo,
      journal, dumpBounds: { community: 16 * 1024 * 1024, umami: 16 * 1024 * 1024 },
      coordinator: () => ({
        drain: (_lease, signal) => tracker.pauseAndDrain(signal),
        resume: async () => tracker.resume(),
      }),
      command: async args => {
        if (args[0] === "pg_dump") {
          expect(tracker.status()).toEqual({ paused: true, active: 0 });
          await writeFile(args.find(arg => arg.startsWith("--file="))!.slice(7), "dump");
        } else {
          expect(args[0]).toBe("restic");
          expect(tracker.status().paused).toBe(false);
        }
      },
    });
    const expected = [common + ".webp", after + ".avif"].sort();
    expect(reads.filter(x => !x.paused).map(x => x.key).sort()).toEqual([common + ".webp", before + ".avif"].sort());
    expect(reads.filter(x => x.paused).map(x => x.key)).toEqual([after + ".avif"]);
    expect(manifest.publicCas?.map(x => x.key).sort()).toEqual(expected);
    expect((await readdir(join(bundle, "public-cas"))).sort()).toEqual(expected);
    for (const entry of manifest.publicCas!) {
      expect(await fileDigest(join(bundle, "public-cas", entry.key))).toEqual({ size: entry.size, sha256: entry.sha256 });
    }
  } finally {
    fetcher.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});

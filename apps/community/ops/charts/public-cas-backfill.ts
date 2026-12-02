import { tmpdir } from "node:os";
import { backfillLegacyAvatar } from "../../src/media-worker/avatar-cas-backfill";
import { backfillPublicChartCas } from "../../src/media-worker/chart-public-cas-backfill";
import { createDb } from "../../src/server/db/client";
import { createBoss } from "../../src/server/jobs/boss";
import { publicCasFromEnv } from "../../src/server/storage/public-cas";
import { createStorageContext } from "../../src/server/storage/runtime";
import { createLogger } from "../../src/shared/log";
import { assertNormalStorageStartup } from "../backup/restore";

const [apply, kind, ...ids] = process.argv.slice(2);
if (apply !== "--apply" || !["charts", "avatar"].includes(kind) || !ids.length ||
  (kind === "avatar" && ids.length !== 1))
  throw new Error("Usage: backfill.ts --apply charts <public-id> [...] or --apply avatar <user-id>");

await assertNormalStorageStartup();
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");
const { db, pool } = createDb(databaseUrl);
const log = createLogger();
let boss: ReturnType<typeof createBoss> | undefined;
try {
  const storage = createStorageContext({
    db, log, role: "web",
    boss: async () => {
      if (boss) return boss;
      boss = createBoss(databaseUrl, "sender");
      boss.on("error", () => log.error("public_cas_backfill_queue_error"));
      await boss.start();
      return boss;
    },
  });
  const ctx = { ...storage, config: { ...storage.config, tempDir: tmpdir() },
    publicCas: publicCasFromEnv(process.env, db) };
  if (kind === "charts") {
    console.log(JSON.stringify(await backfillPublicChartCas(ctx, ids)));
  } else {
    const result = await backfillLegacyAvatar(ctx, ids[0], AbortSignal.timeout(120_000));
    console.log(JSON.stringify({ migrated: result !== null }));
  }
} finally {
  await boss?.stop({ graceful: false, timeout: 1_000 });
  await pool.end();
}

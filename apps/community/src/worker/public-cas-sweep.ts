import { sql } from "drizzle-orm";
import { publicCasUrl, publicCasWriteLock } from "../server/storage/public-cas";
import { lockStorageMutation } from "../server/storage/transactions";
import type { StorageContext } from "../server/storage/contracts";

export async function purgePublicCasUrl(
  config: { zoneId: string; purgeToken: string }, url: string, signal: AbortSignal, fetcher = fetch,
) {
  const response = await fetcher(`https://api.cloudflare.com/client/v4/zones/${config.zoneId}/purge_cache`, {
    method: "POST", redirect: "error", signal,
    headers: { authorization: `Bearer ${config.purgeToken}`, "content-type": "application/json" },
    body: JSON.stringify({ files: [url] }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("PUBLIC_CAS_CF_PURGE_STATUS");
  }
  const result = await response.json();
  if (result?.success !== true || !Array.isArray(result.errors) || result.errors.length)
    throw new Error("PUBLIC_CAS_CF_PURGE_FAILED");
}

export async function sweepPublicCas(
  ctx: StorageContext,
  signal: AbortSignal,
  purge = purgePublicCasUrl,
) {
  if (ctx.config.role !== "control" || !ctx.publicCas) return;
  const config = ctx.config;
  const store = ctx.publicCas;
  const lock = publicCasWriteLock(ctx.db);
  const candidates = await ctx.db.execute<{ key: string }>(sql`
    select key from public_cas_objects
    where greatest(claimed_until, retry_after) <= clock_timestamp()
    order by greatest(claimed_until, retry_after), key limit 20`);
  for (const { key } of candidates.rows) {
    if (signal.aborted) break;
    try {
      await lock(key, async tx => {
        await lockStorageMutation(tx);
        const [candidate] = (await tx.execute<{ eligible: boolean }>(sql`
          select greatest(claimed_until, retry_after) <= clock_timestamp() as eligible
          from public_cas_objects where key=${key} for update`)).rows;
        if (!candidate?.eligible) return;
        const [{ in_use }] = (await tx.execute<{ in_use: boolean }>(sql`
          select exists (
            select 1 from chart_versions v join charts c on c.id=v.chart_id
            where c.deleted_at is null and v.deleted_at is null and v.cas_manifest is not null
              and (v.cas_manifest->'files' @> jsonb_build_array(jsonb_build_object('key', ${key}::text))
                or v.cas_manifest->'preview' @> jsonb_build_array(jsonb_build_object('key', ${key}::text)))
          ) or exists (
            select 1 from avatar_cas a join avatar_cas_objects o on o.id=a.object_id
            where o.webp_sha256 || '.webp'=${key} or o.avif_sha256 || '.avif'=${key}
          ) as in_use`)).rows;
        if (in_use) {
          await tx.execute(sql`update public_cas_objects set retry_after=clock_timestamp() + interval '10 minutes' where key=${key}`);
          return;
        }
        const url = publicCasUrl(key);
        await store.remove({ key, signal });
        await purge(config, url, signal);
        await tx.execute(sql`delete from public_cas_objects where key=${key}`);
      });
    } catch {
      ctx.log.warn("public_cas_cleanup_deferred");
      // A missing object with unpurged cache must remain discoverable for retry.
      await ctx.db.execute(sql`update public_cas_objects set retry_after=clock_timestamp() + interval '1 minute'
        where key=${key} and retry_after <= clock_timestamp()`).catch(() => {});
    }
  }
}

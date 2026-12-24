import { beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";

beforeAll(resetTestDatabase);
const hash = "e".repeat(64);

test("source-suffix constraints allow 1..16 normalized characters and reject malformed keys in PostgreSQL", async () => {
  const { db } = testDbHandle();
  const rollback = new Error("ROLLBACK_ISOLATED_SUFFIX_KEYS");
  await db.transaction(async tx => {
    for (const suffix of ["x", "jpeg", "customsource", "abcdefghijklmnop", "bin"]) {
      const key = `${hash}.${suffix}`;
      await tx.execute(sql`insert into public_cas_objects(key,claimed_until) values(${key},now()) on conflict do nothing`);
      await tx.execute(sql`insert into dash_media_notes(key,note) values(${key},'source suffix') on conflict do nothing`);
    }
    throw rollback;
  }).catch(error => { if (error !== rollback) throw error; });
  for (const key of [`${"e".repeat(63)}.txt`, `${hash}.`, `${hash}.ABCDEFGHIJKLMNOP`, `${hash}.abcdefghijklmnopq`, `${hash}.x-y`, `${hash}.é`, `${hash}.txt\n`, `${hash}.png/x`]) {
    await expect(Promise.resolve(db.execute(sql`insert into public_cas_objects(key,claimed_until) values(${key},now())`))).rejects.toMatchObject({cause:{code:"23514"}});
    await expect(Promise.resolve(db.execute(sql`insert into dash_media_notes(key,note) values(${key},'invalid')`))).rejects.toMatchObject({cause:{code:"23514"}});
  }
});

test("0044 upgrades historical key checks without changing existing claims or notes", async () => {
  const { db } = testDbHandle();
  const rollback = new Error("ROLLBACK_ISOLATED_SUFFIX_UPGRADE");
  const migration = await Bun.file(new URL("../db/migrations/0044_public_cas_source_suffix.sql", import.meta.url)).text();
  await db.transaction(async tx => {
    // Only the disposable _test database is reachable; rollback preserves other test fixtures.
    await tx.execute(sql`delete from public_cas_objects`);
    await tx.execute(sql`delete from dash_media_notes`);
    await tx.execute(sql.raw("alter table public_cas_objects drop constraint public_cas_objects_key_check; alter table public_cas_objects add constraint historical_cas_key_check check (key ~ '^[a-f0-9]{64}\\.[a-z0-9]{2,5}$'); alter table dash_media_notes drop constraint dash_media_notes_key_check; alter table dash_media_notes add constraint historical_notes_key_check check (key ~ '^[a-f0-9]{64}\\.[a-z0-9]{2,5}$')"));
    const key = `${hash}.bin`;
    await tx.execute(sql`insert into public_cas_objects(key,claimed_until,retry_after) values(${key},'2026-12-01T00:00:00Z','2026-12-02T00:00:00Z')`);
    await tx.execute(sql`insert into dash_media_notes(key,note) values(${key},'legacy note remains intact')`);
    const beforeClaims = await tx.execute(sql`select * from public_cas_objects`);
    const beforeNotes = await tx.execute(sql`select * from dash_media_notes`);
    await tx.execute(sql.raw(migration));
    expect((await tx.execute(sql`select * from public_cas_objects`)).rows).toEqual(beforeClaims.rows);
    expect((await tx.execute(sql`select * from dash_media_notes`)).rows).toEqual(beforeNotes.rows);
    for (const suffix of ["x", "abcdefghijklmnop"]) {
      await tx.execute(sql`insert into public_cas_objects(key,claimed_until) values(${`${hash}.${suffix}`},now())`);
      await tx.execute(sql`insert into dash_media_notes(key,note) values(${`${hash}.${suffix}`},'new source suffix')`);
    }
    throw rollback;
  }).catch(error => { if (error !== rollback) throw error; });
});

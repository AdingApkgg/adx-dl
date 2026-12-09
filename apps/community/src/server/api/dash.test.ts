import { expect, test } from "bun:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import type { AppEnv } from "../app-env";
import type { ApiServices } from "../services/api-services";
import { dashRoutes } from "./dash";

function fixture() {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const dialect = new PgDialect();
  const access = {
    from() { return this; },
    innerJoin() { return this; },
    async where() { return [{ publicId: 1n }]; },
  };
  const tx = {
    async execute(query: SQL) {
      const compiled = dialect.sqlToQuery(query);
      if (compiled.sql.startsWith("set local")) return { rows: [] };
      queries.push(compiled);
      return { rows: compiled.sql.includes("insert into dash_media_notes")
        ? [{ note: "source note" }]
        : [{ key: compiled.params[0], name: "source", note: "", referenceCount: 1, references: [] }] };
    },
  };
  const db = {
    select: () => access,
    transaction: (run: (transaction: typeof tx) => Promise<unknown>) => run(tx),
  };
  const app = new Hono<AppEnv>().use(async (c, next) => {
    c.set("auth", { user: { id: "admin" } } as AppEnv["Variables"]["auth"]);
    c.set("services", { db, adminPublicIds: ["1"] } as unknown as ApiServices);
    await next();
  }).route("/dash", dashRoutes);
  return { app, queries };
}

test("dashboard media details and notes accept safe source suffixes including unknown and legacy keys", async () => {
  const { app, queries } = fixture();
  for (const suffix of ["7", "abcdefghijklmnop", "jpeg", "customsource", "bin"]) {
    const key = `${"a".repeat(64)}.${suffix}`;
    const detail = await app.request(`/dash/media/${key}`);
    expect(detail.status, suffix).toBe(200);
    expect(detail.headers.get("cache-control")).toBe("private, no-store");
    expect(queries.at(-1)?.params).toContain(key);
    const note = await app.request(`/dash/media/${key}/note`, {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: "source note" }),
    });
    expect(note.status, suffix).toBe(200);
    expect(await note.json()).toEqual({ note: "source note" });
    expect(queries.at(-1)?.params).toContain(key);
  }
  expect(queries).toHaveLength(10);
});

test("dashboard media rejects unsafe or non-normalized keys before querying media", async () => {
  const { app, queries } = fixture();
  for (const key of [
    `${"a".repeat(64)}.`, `${"a".repeat(64)}.${"a".repeat(17)}`, `${"a".repeat(64)}.JPG`,
    `${"a".repeat(64)}.x-y`, `${"a".repeat(64)}.x_y`, `${"a".repeat(64)}.é`,
    `${"g".repeat(64)}.txt`, `${"a".repeat(63)}.txt`, `${"a".repeat(64)}.txt\n`,
  ]) {
    const path = `/dash/media/${encodeURIComponent(key)}`;
    expect((await app.request(path)).status, key).toBe(404);
    expect((await app.request(`${path}/note`, {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: "source note" }),
    })).status, key).toBe(404);
  }
  expect(queries).toEqual([]);
});

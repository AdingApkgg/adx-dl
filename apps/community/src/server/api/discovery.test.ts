import { expect, test } from "bun:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { Hono } from "hono";

import type { AppEnv } from "../app-env";
import { createInProcessApi, IN_PROCESS_ENV } from "../in-process-api";
import type { ApiServices } from "../services/api-services";
import { discoveryRoutes } from "./discovery";

const dialect = new PgDialect();
function fixture(libraryReady: () => boolean | Promise<boolean> = () => true) {
  const queries: string[] = [];
  let snapshots = 0;
  let active = 0;
  const finished = Promise.withResolvers<void>();
  const mock = drizzle.mock();
  const tx = {
    select: mock.select.bind(mock),
    execute: async (query: SQL) => {
      const { sql } = dialect.sqlToQuery(query);
      queries.push(sql);
      if (sql.startsWith("select ready from chart_library_status")) return { rows: [{ ready: await libraryReady() }] };
      if (sql.startsWith("with tags as")) return { rows: [{ key: "tag", label: "Tag", count: 1 }] };
      return { rows: [] };
    },
  };
  const db = { transaction: async (run: (value: typeof tx) => Promise<unknown>, options: unknown) => {
    expect(options).toEqual({ isolationLevel: "repeatable read", accessMode: "read only" });
    snapshots++;
    active++;
    try { return await run(tx); } finally { active--; finished.resolve(); }
  } };
  const app = new Hono<AppEnv>().use(async (c, next) => {
    c.set("services", { storage: { db } } as unknown as ApiServices);
    await next();
    c.header("Set-Cookie", "session=renewed; Path=/");
  }).route("/api/v1", discoveryRoutes);
  return { app, queries, finished: finished.promise, get snapshots() { return snapshots; }, get active() { return active; } };
}

const streamPath = "/api/v1/discovery/stream";
const group = { status: "ready", items: [], total: 0, nextCursor: null };
const charts = { collected: group, updated: group };
const extras = { lists: group, tags: { status: "ready", items: [{ key: "tag", label: "Tag", count: 1 }] }, daily: null };

test("streams from the same transaction and preserves the legacy discovery JSON contract", async () => {
  const legacy = fixture();
  const legacyResponse = await legacy.app.request("/api/v1/discovery");
  expect(legacyResponse.status).toBe(200);
  expect(await legacyResponse.json()).toEqual({ ...charts, ...extras, randomAvailable: false });
  expect(legacy.snapshots).toBe(1);

  const ready = Promise.withResolvers<boolean>();
  const streamed = fixture(() => ready.promise);
  const cookies: string[] = [];
  const api = createInProcessApi(streamed.app, new Request("https://adxc.test/discover"), {
    origin: "https://adxc.test", requestId: "discover", clientIp: "127.0.0.1",
  }, cookie => cookies.push(cookie));
  const response = await api.api.v1.discovery.stream.$get();
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(cookies).toEqual(["session=renewed; Path=/"]);
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  try {
    const frame = await reader.read();
    expect(JSON.parse(decoder.decode(frame.value))).toEqual(charts);
    expect(streamed.active).toBe(1);
    expect(streamed.queries.filter(sql => sql.startsWith("with ranked0"))).toHaveLength(2);
  } finally {
    ready.resolve(true);
  }
  expect(JSON.parse(decoder.decode((await reader.read()).value))).toEqual(extras);
  expect((await reader.read()).done).toBe(true);
  expect(streamed.snapshots).toBe(1);
  expect(streamed.active).toBe(0);
  expect(streamed.queries).toEqual(legacy.queries);
});

test("extras storage failure does not discard the chart frame or make the stream public", async () => {
  const failed = fixture(() => false);
  const response = await failed.app.request(streamPath, undefined, IN_PROCESS_ENV);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(`${JSON.stringify(charts)}\n`);
  expect((await failed.app.request(streamPath)).status).toBe(404);
  expect(failed.snapshots).toBe(1);
  expect(failed.active).toBe(0);
});

test("canceling the stream skips discovery groups that have not started", async () => {
  const ready = Promise.withResolvers<boolean>();
  const started = Promise.withResolvers<void>();
  const f = fixture(() => { started.resolve(); return ready.promise; });
  const response = await f.app.request(streamPath, undefined, IN_PROCESS_ENV);
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  try {
    expect((await reader.read()).done).toBe(false);
    await started.promise;
    await reader.cancel();
  } finally {
    ready.resolve(true);
  }
  // The already-running lists group may complete; no tag or daily group starts afterward.
  await f.finished;
  expect(f.queries.filter(sql => sql.startsWith("savepoint"))).toEqual([
    "savepoint search_charts", "savepoint search_charts", "savepoint search_lists",
  ]);
});

import { beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { apiRoutes } from "./v1";
import type { AppEnv } from "../app-env";
import type { AuthSession } from "../auth/auth";
import { playSettingsBackups, user } from "../db/schema";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";
import type { PlaySettingsBackupDto } from "@/shared/play-settings-backup";

const path = "/api/v1/me/play-settings-backup";
const preference = { speed: 6.5, volume: 63, hitVolume: 47, guideVolume: 4, brightness: 28, line: "noLine", feedback: false } as const;
const cache = "private, no-store";

beforeAll(resetTestDatabase);

async function fixture() {
  const { db } = testDbHandle();
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
  await db.insert(user).values([a, b].map(id => ({ id, name: "Player", email: `${id}@placeholder.invalid` })));
  const app = new Hono<AppEnv>().use(async (c, next) => {
    const id = c.req.header("x-test-account");
    c.set("auth", id ? { user: { id } } as AuthSession : null);
    c.set("services", { db } as AppEnv["Variables"]["services"]);
    await next();
  }).route("/", apiRoutes);
  const request = (method: "GET" | "PUT", account?: string, actor: string | null | undefined = account, data?: unknown, search = "") => (
    app.request(`${path}${search}`, {
      method,
      headers: { ...(account ? { "x-test-account": account } : {}), ...(actor ? { "X-AstroDX-Actor": actor } : {}),
        ...(data === undefined ? {} : { "content-type": "application/json" }) },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    })
  );
  return { app, db, a, b, request };
}

async function backup(response: Response): Promise<PlaySettingsBackupDto> {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe(cache);
  return response.json() as Promise<PlaySettingsBackupDto>;
}

test("both methods bind the mandatory actor header to the session and do not cache errors", async () => {
  const { a, b, request } = await fixture();
  for (const method of ["GET", "PUT"] as const) {
    for (const [session, actor, expected] of [[undefined, a, 401], [a, null, 403], [a, b, 403]] as const) {
      const response = await request(method, session, actor, method === "PUT" ? preference : undefined);
      expect(response.status).toBe(expected);
      expect(response.headers.get("cache-control")).toBe(cache);
    }
  }
});

test("account snapshots start empty, are isolated, and are replaced only by an explicit valid PUT", async () => {
  const { a, b, app, request } = await fixture();
  expect(await backup(await request("GET", a))).toEqual({ backup: null });
  const first = await backup(await request("PUT", a, a, preference));
  expect(first).toEqual({ backup: { settings: preference, updatedAt: expect.any(String) } });
  expect(await backup(await request("GET", b))).toEqual({ backup: null });
  const other = await backup(await request("PUT", b, b, { ...preference, volume: 30 }));

  expect((await request("GET", a, a, undefined, `?actorId=${b}`)).status).toBe(400);
  expect((await request("PUT", a, a, preference, `?actorId=${b}`)).status).toBe(400);
  for (const invalid of [null, { speed: 6 }, { ...preference, judgeA: 1 }, { ...preference, panelButtons: false }, { ...preference, userId: b }]) {
    expect((await request("PUT", a, a, invalid)).status).toBe(400);
  }
  const raw = (body: string) => app.request(path, { method: "PUT", headers: {
    "x-test-account": a, "X-AstroDX-Actor": a, "content-type": "application/json",
  }, body });
  expect((await raw("{")).status).toBe(400);
  const oversized = await raw(`${JSON.stringify(preference)}${" ".repeat(2048)}`);
  expect(oversized.status).toBe(413);
  expect(oversized.headers.get("cache-control")).toBe(cache);
  expect(await backup(await request("GET", a))).toEqual(first);

  const updated = await backup(await request("PUT", a, a, { ...preference, speed: 4 }));
  expect(updated.backup?.settings.speed).toBe(4);
  expect(await backup(await request("GET", a))).toEqual(updated);
  expect(await backup(await request("GET", b))).toEqual(other);
});

test("a backup is purged with its owning account", async () => {
  const { a, request, db } = await fixture();
  await backup(await request("PUT", a, a, preference));
  await db.delete(user).where(eq(user.id, a));
  expect(await db.select().from(playSettingsBackups).where(eq(playSettingsBackups.userId, a))).toEqual([]);
});

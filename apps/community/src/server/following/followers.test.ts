import { beforeAll, expect, test } from "bun:test";
import { eq, inArray, or } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { FollowersPage } from "@/shared/following";
import type { AppEnv } from "../app-env";
import { followingRoutes } from "../api/following";
import { communityFollows, communityFollowingAccounts, communityPrivateStates, user, userPublicIds } from "../db/schema";
import { StorageError } from "../storage/errors";
import { withStorageTransaction } from "../storage/transactions";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";
import { exportTestUserIds } from "../testing/user-public-ids";
import { recordPrivateFact } from "./journal";

beforeAll(resetTestDatabase);

test("private followers list returns only the session owner's durable followers and scopes pagination", async () => {
  const { db } = testDbHandle();
  const now = new Date("2026-10-01T10:00:00Z");
  const names = ["Owner", "Outsider", "Fá%_谱", "FáAB谱", "Pending", "Cut off", "Unexported relation", "Unexported identity",
    ...Array.from({ length: 19 }, (_, index) => `Regular ${index}`)];
  const ids = names.map(() => crypto.randomUUID());
  const [owner, outsider, mutual, literalDecoy, pending, cutoff, unexported, hiddenId, ...regulars] = ids;
  const relationIds = new Map<string, string>();
  const privateKeys: string[] = [`account:${cutoff}`];

  async function seedFollow(follower: string, target: string, state: { at?: Date; revision?: number; notify?: boolean; unfollowed?: boolean } = {}) {
    const id = crypto.randomUUID();
    const updatedAt = state.at ?? now;
    const followedAt = state.unfollowed ? null : updatedAt;
    const notifySince = state.notify ? followedAt : null;
    const revision = state.revision ?? 1;
    privateKeys.push(`follow:${id}`);
    await withStorageTransaction(db, async tx => {
      const journalSequence = await recordPrivateFact(tx, {
        version: 1, entity: "follow", id, userId: follower, authorId: target, revision,
        followedAt: followedAt?.toISOString() ?? null, notifySince: notifySince?.toISOString() ?? null, updatedAt: updatedAt.toISOString(),
      });
      await tx.insert(communityFollows).values({
        id, userId: follower, authorId: target, revision, followedAt, notifySince, updatedAt, journalSequence,
      });
    });
    if (target === owner) relationIds.set(follower, id);
  }

  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    const id = c.req.header("x-test-account");
    c.set("auth", id ? { user: { id } } as never : null);
    c.set("services", { storage: { db } } as never);
    await next();
  });
  app.onError((e, c) => {
    if (e instanceof HTTPException) return e.getResponse();
    if (e instanceof StorageError) return c.json({ code: e.code }, e.status as 409);
    throw e;
  });
  app.route("/api/v1/me/following", followingRoutes);
  function request(path = "", id: string | null = owner, actor?: string) {
    const headers = new Headers();
    if (id) headers.set("x-test-account", id);
    if (actor) headers.set("x-astrodx-actor", actor);
    return app.request(`/api/v1/me/following/followers${path}`, { headers });
  }

  try {
    await db.insert(user).values(ids.map((id, index) => ({ id, name: names[index], email: `${id}@placeholder.invalid` })));
    for (const follower of [mutual, pending, cutoff, hiddenId, ...regulars]) await seedFollow(follower, owner);
    await seedFollow(literalDecoy, owner, { at: new Date(now.getTime() + 1000) });
    await seedFollow(owner, mutual, { revision: 3, notify: true });
    await seedFollow(owner, literalDecoy, { revision: 2, unfollowed: true });
    await seedFollow(outsider, literalDecoy);
    await withStorageTransaction(db, async tx => {
      const cutoffAt = new Date(now.getTime() + 1000);
      const journalSequence = await recordPrivateFact(tx, {
        version: 1, entity: "account", id: cutoff, revision: 1, cutoffAt: cutoffAt.toISOString(),
      });
      await tx.insert(communityFollowingAccounts).values({ userId: cutoff, revision: 1, cutoffAt, journalSequence });
    });
    await exportTestUserIds();
    await seedFollow(unexported, owner);
    await db.update(userPublicIds).set({ journalSequence: Number.MAX_SAFE_INTEGER }).where(eq(userPublicIds.userId, hiddenId));
    await db.update(user).set({
      status: "pending_deletion", deletionRequestedAt: now, deletionPurgeAt: new Date(now.getTime() + 60_000), deletionDeleteContent: true,
    }).where(eq(user.id, pending));

    const first = await request();
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    const page: FollowersPage = await first.json();
    expect(page.totals).toEqual({ followers: 21, mutual: 1 });
    expect(page.items).toHaveLength(20);
    if (!page.nextCursor) throw Error("Expected a second followers page");
    const cursor = encodeURIComponent(page.nextCursor);
    const next: FollowersPage = await (await request(`?cursor=${cursor}`)).json();
    const tied = [mutual, ...regulars].map(id => relationIds.get(id)!).sort().reverse();
    const ordered = [relationIds.get(literalDecoy)!, ...tied];
    expect([...page.items, ...next.items].map(item => item.id)).toEqual(ordered);
    expect(next.nextCursor).toBeNull();
    for (const query of ["&filter=mutual", "&q=regular"]) expect((await request(`?cursor=${cursor}${query}`)).status).toBe(409);
    expect((await request(`?cursor=${cursor}`, outsider)).status).toBe(409);
    expect((await request("", null)).status).toBe(401);
    expect((await request("", pending)).status).toBe(403);
    expect((await request("", owner, outsider)).status).toBe(403);
    expect((await request(`?userId=${owner}`, outsider)).status).toBe(400);
    expect(await (await request("", outsider)).json()).toEqual({ items: [], nextCursor: null, totals: { followers: 0, mutual: 0 } });

    const [identity] = await db.select({ publicId: userPublicIds.publicId }).from(userPublicIds).where(eq(userPublicIds.userId, mutual));
    const staleFollowBack = await app.request(`/api/v1/me/following/authors/${identity.publicId}`, {
      method: "PUT",
      headers: { "x-test-account": outsider, "x-astrodx-actor": owner, "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 0, following: true, notify: false }),
    });
    expect(staleFollowBack.status).toBe(403);
    const expected = {
      id: relationIds.get(mutual), followedAt: now.toISOString(),
      follower: { publicId: identity.publicId.toString(), name: "Fá%_谱", image: null },
      relationship: { revision: 3, following: true, notify: true, followedAt: now.toISOString() },
    };
    for (const query of ["?filter=mutual", `?q=${encodeURIComponent("FÁ%_")}`, `?q=${identity.publicId}`]) {
      expect(await (await request(query)).json()).toEqual({
        items: [expected], nextCursor: null, totals: { followers: 21, mutual: 1 },
      });
    }
    const notFollowing: FollowersPage = await (await request("?filter=not_following")).json();
    expect(notFollowing.items).toHaveLength(20);
    expect(notFollowing.items[0].relationship).toEqual({ revision: 2, following: false, notify: false, followedAt: null });
    expect(notFollowing.items.every(item => item.relationship.following === false)).toBe(true);
  } finally {
    await db.delete(communityPrivateStates).where(inArray(communityPrivateStates.key, privateKeys));
    await db.delete(communityFollows).where(or(inArray(communityFollows.userId, ids), inArray(communityFollows.authorId, ids)));
    await db.delete(communityFollowingAccounts).where(inArray(communityFollowingAccounts.userId, ids));
    await db.delete(user).where(inArray(user.id, ids));
  }
});

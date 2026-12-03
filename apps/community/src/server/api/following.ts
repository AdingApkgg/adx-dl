import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { isPublicChartId } from "@/shared/chart-public-id";
import { isPublicUserId } from "@/shared/user-public-id";
import { FOLLOWER_SEARCH_MAX } from "@/shared/following";
import { StorageUnavailableError } from "../storage/errors";
import { getFollow, listFollowing, removeFollower, setFollow } from "../following/relationships";
import { listFeed } from "../following/events";
import { listFollowers } from "../following/followers";
import { getAccountBlock, listBlockedAccounts, setAccountBlock } from "../following/blocks";
import { getNotificationPreferences, setNotificationPreferences } from "../following/preferences";
const query=z.object({cursor:z.string().max(512).optional()}).strict();
const followerQuery = query.extend({
  q: z.string().trim().max(FOLLOWER_SEARCH_MAX).refine(value => !/[\p{Cc}\p{Cs}]/u.test(value)).optional(),
  filter: z.enum(["mutual", "not_following"]).optional(),
});
const input=z.object({expectedRevision:z.number().int().min(0).max(2147483646),following:z.boolean(),notify:z.boolean()}).strict();
const parse=<T>(schema:z.ZodType<T>,value:unknown):T=>{const r=schema.safeParse(value);if(!r.success)throw new HTTPException(400);return r.data;};
const publicUserId = z.string().refine(isPublicUserId);
const notificationPreferences = z.strictObject({ newFollower: z.boolean(), reply: z.boolean(), authorUpdate: z.boolean() });

function storage(c: Context<AppEnv>) {
 const context = c.get("services").storage;
 if (!context) throw new StorageUnavailableError();
 return context;
}

async function body(c: Context<AppEnv>) {
 try { return await c.req.json(); } catch { throw new HTTPException(400); }
}

export const followingRoutes=new Hono<AppEnv>()
 .use(async (c, next) => {
  c.header("cache-control", "private, no-store");
  c.header("x-robots-tag", "noindex, nofollow");
  const { user } = currentAuth(c);
  const expectedActor = c.req.header("x-astrodx-actor");
  if (expectedActor !== undefined && expectedActor !== user.id) throw new HTTPException(403);
  await next();
 })
 .get("/",async c=>{const s=c.get("services").storage;if(!s)throw new StorageUnavailableError();return c.json(await listFollowing(s,currentAuth(c).user.id,parse(query,c.req.query()).cursor));})
 .get("/followers", async c => {
  const storage = c.get("services").storage;
  if (!storage) throw new StorageUnavailableError();
  const filters = parse(followerQuery, c.req.query());
  return c.json(await listFollowers(storage.db, currentAuth(c).user.id, filters));
 })
 .delete("/followers/:publicId", async c => {
  await removeFollower(storage(c), currentAuth(c).user.id, parse(publicUserId, c.req.param("publicId")));
  return c.body(null, 204);
 })
 .get("/blocks", async c => c.json(await listBlockedAccounts(
  c.get("services").db, currentAuth(c).user.id, parse(query, c.req.query()).cursor,
 )))
 .get("/blocks/:publicId", async c => c.json(await getAccountBlock(
  c.get("services").db, currentAuth(c).user.id, parse(publicUserId, c.req.param("publicId")),
 )))
 .put("/blocks/:publicId", async c => {
  const { blocked } = parse(z.strictObject({ blocked: z.boolean() }), await body(c));
  await setAccountBlock(storage(c), currentAuth(c).user.id, parse(publicUserId, c.req.param("publicId")), blocked);
  return c.body(null, 204);
 })
 .get("/notification-preferences", async c => c.json(await getNotificationPreferences(c.get("services").db, currentAuth(c).user.id)))
 .put("/notification-preferences", async c => c.json(await setNotificationPreferences(
  storage(c), currentAuth(c).user.id, parse(notificationPreferences, await body(c)),
 )))
 .get("/feed",async c=>{const s=c.get("services").storage;if(!s)throw new StorageUnavailableError();return c.json(await listFeed(s,currentAuth(c).user.id,parse(query,c.req.query()).cursor));})
 .get("/authors/:publicId",async c=>{const s=c.get("services").storage;if(!s)throw new StorageUnavailableError();return c.json(await getFollow(s,currentAuth(c).user.id,parse(z.string().refine(isPublicChartId),c.req.param("publicId"))));})
 .put("/authors/:publicId",async c=>{const s=c.get("services").storage;if(!s)throw new StorageUnavailableError();let value:unknown;try{value=await c.req.json();}catch{throw new HTTPException(400);}return c.json(await setFollow(s,currentAuth(c).user.id,parse(z.string().refine(isPublicChartId),c.req.param("publicId")),parse(input,value)));});

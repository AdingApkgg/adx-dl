import { Hono } from "hono";

import { hasVisibleLiveProfile } from "@/shared/live-profile";
import { publicLiveProfile } from "../location/live-profile";
import type { AppEnv } from "../app-env";
import { isPublicUserId } from "@/shared/user-public-id";
import { isShortId } from "../auth/short-id";
import { jsonError } from "../errors";
import { getPublicLiveProfileTarget, getPublicProfile } from "../services/profile";

// 公开的用户资料，不要求登录。必须链式定义：Hono RPC 从返回类型推导每个接口。
export const userRoutes = new Hono<AppEnv>().get("/:id", async (c) => {
  const id = c.req.param("id");
  // 格式不对的 id 不去查库，和查不到一样返回 404。
  const profile = (isShortId(id) || isPublicUserId(id)) ? await getPublicProfile(c.get("services").db, id) : null;
  if (!profile) {
    return jsonError(c, 404, "NOT_FOUND", "User not found");
  }
  return c.json(profile, 200, { "Cache-Control": "private, no-store" });
}).get("/:id/live", async (c) => {
  const { db, liveProfile } = c.get("services");
  const target = await getPublicLiveProfileTarget(db, c.req.param("id"));
  if (!target) return jsonError(c, 404, "NOT_FOUND", "User not found");
  const prefs = target.prefs;
  const current = prefs && hasVisibleLiveProfile(prefs.settings)
    ? await liveProfile?.read(target.id, prefs.revision)
    : null;
  const live = current && prefs ? publicLiveProfile(current.value, prefs.settings) : null;
  return c.json({ live, freshForMs: live && current ? current.freshForMs : 0 }, 200, { "Cache-Control": "private, no-store" });
});

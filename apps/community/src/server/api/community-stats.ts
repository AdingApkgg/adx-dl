import { Hono } from "hono";
import { validator } from "hono/validator";
import { HTTPException } from "hono/http-exception";
import { chartActivityInput, chartPlayInput, leaderboardApiFilters } from "@/shared/community-stats";
import { isPublicChartId } from "@/shared/chart-public-id";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { chartStats, publicCommunityStats, publicLeaderboard, recordChartActivity, recordChartPlay, setChartLike } from "../services/community-stats";

function chartId(value: string) {
  if (!isPublicChartId(value)) throw new HTTPException(404);
  return value;
}
export const statsRoutes = new Hono<AppEnv>()
  .use(async (c, next) => { c.header("cache-control", "private, no-store"); await next(); })
  .get("/", async c => c.json(await publicCommunityStats(c.get("services").db)))
  .get("/leaderboard", validator("query", value => {
    const parsed = leaderboardApiFilters.safeParse(value);
    if (!parsed.success) throw new HTTPException(400);
    return parsed.data;
  }), async c => {
    const { days = "7", sort = "downloads" } = c.req.valid("query");
    return c.json({ items: await publicLeaderboard(c.get("services").db, days === "all" ? days : Number(days), sort) });
  })
  .post("/activity", validator("json", value => {
    const parsed = chartActivityInput.safeParse(value);
    if (!parsed.success) throw new HTTPException(400);
    return parsed.data;
  }), async c => {
    const { metric, publicIds } = c.req.valid("json");
    await recordChartActivity(c.get("services").db, metric, publicIds);
    return c.body(null, 204);
  })
  .post("/play", validator("json", value => {
    const parsed = chartPlayInput.safeParse(value);
    if (!parsed.success) throw new HTTPException(400);
    return parsed.data;
  }), async c => {
    if (!await recordChartPlay(c.get("services").db, c.req.valid("json"))) throw new HTTPException(404);
    return c.body(null, 204);
  })
  .get("/charts/:id", async c => {
    const stats = await chartStats(c.get("services").db, chartId(c.req.param("id")), c.get("auth")?.user.id);
    if (!stats) throw new HTTPException(404);
    return c.json(stats);
  })
  .put("/charts/:id/like", validator("json", value => {
    if (!value || typeof value !== "object" || typeof value.liked !== "boolean") throw new HTTPException(400);
    return { liked: value.liked as boolean };
  }), async c => {
    const result = await setChartLike(c.get("services").db, currentAuth(c).user.id, chartId(c.req.param("id")), c.req.valid("json").liked);
    if (!result) throw new HTTPException(404);
    return c.json(result);
  });

import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import type { z } from "zod";
import { playRecordInputSchema, playRunIdSchema, playScoreHistoryQuerySchema, playScoreQuerySchema, playScoreSubmitSchema } from "@/shared/play-scores";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { publishPlayScore, readPlayScoreBoard, readPlayScoreHistory, removePlayScore, removePlayScoreRun, savePlayScoreRun } from "../services/play-scores";

const ACTOR = "x-astrodx-actor";
const invalid = () => new HTTPException(400, { message: "Invalid play score request" });

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw invalid();
  return parsed.data;
}

const requireActor = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.header(ACTOR) !== currentAuth(c).user.id) throw new HTTPException(403);
  await next();
});
const scoreQuery = validator("query", value => parse(playScoreQuerySchema, value));

function db(c: Context<AppEnv>) {
  return c.get("services").db;
}

export const playScoreRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header("cache-control", "private, no-store");
    c.header("x-content-type-options", "nosniff");
    c.header("x-robots-tag", "noindex, nofollow");
    await next();
  })
  .get("/charts/:id", scoreQuery, async c => {
    const viewer = c.get("auth")?.user.id;
    const header = c.req.header(ACTOR);
    if (header !== undefined && header !== viewer) throw new HTTPException(403);
    return c.json(await readPlayScoreBoard(db(c), c.req.param("id"), c.req.valid("query"), viewer, header !== undefined));
  })
  .post("/charts/:id", requireActor, validator("json", value => parse(playScoreSubmitSchema, value)), async c =>
    c.json(await publishPlayScore(db(c), currentAuth(c).user.id, c.req.param("id"), c.req.valid("json"))))
  .delete("/charts/:id", requireActor, scoreQuery, async c =>
    c.json(await removePlayScore(db(c), currentAuth(c).user.id, c.req.param("id"), c.req.valid("query"))))
  .get("/history", requireActor, validator("query", value => parse(playScoreHistoryQuerySchema, value)), async c => {
    const { difficulty, ...filters } = c.req.valid("query");
    return c.json(await readPlayScoreHistory(db(c), currentAuth(c).user.id,
      { ...filters, ...(difficulty !== undefined ? { difficulty: Number(difficulty) } : {}) }));
  })
  .post("/history", requireActor, validator("json", value => parse(playRecordInputSchema, value)), async c =>
    c.json(await savePlayScoreRun(db(c), currentAuth(c).user.id, c.req.valid("json"))))
  .delete("/history/:id", requireActor, async c =>
    c.json(await removePlayScoreRun(db(c), currentAuth(c).user.id, parse(playRunIdSchema, c.req.param("id")))));

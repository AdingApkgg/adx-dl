import { Hono } from "hono";
import { validator } from "hono/validator";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { dashFeedbackFilter, feedbackFilter, feedbackUpdateInput, surveyAnswersInput, surveyInput, ticketInput } from "@/shared/feedback";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { answerSurvey, createFeedback, listDashFeedback, listFeedback, readFeedback, updateFeedback } from "../services/feedback";
import { dashAccess } from "../services/dash";

export function feedbackInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HTTPException(400, { message: "Invalid feedback request" });
  return parsed.data;
}
const id = z.uuid();
const filters = validator("query", value => feedbackInput(feedbackFilter, value));

export const feedbackRoutes = new Hono<AppEnv>()
  .use(async (c, next) => { c.header("cache-control", "private, no-store"); await next(); })
  .get("/", filters, async c => c.json(await listFeedback(c.get("services").db, c.req.valid("query"))))
  .post("/", validator("json", value => feedbackInput(ticketInput, value)), async c => {
    const created = await createFeedback(c.get("services").db, currentAuth(c).user.id, c.req.valid("json"));
    return c.json(created, created.existing ? 200 : 201);
  })
  .get("/:id", async c => c.json(await readFeedback(c.get("services").db, feedbackInput(id, c.req.param("id")), c.get("auth")?.user.id ?? null)))
  .put("/:id/answers", validator("json", value => feedbackInput(surveyAnswersInput, value)), async c => c.json(await answerSurvey(
    c.get("services").db, currentAuth(c).user.id, feedbackInput(id, c.req.param("id")), c.req.valid("json").answers,
  )));

export const dashFeedbackRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    const services = c.get("services");
    if (!await dashAccess(services, currentAuth(c).user.id)) throw new HTTPException(403);
    await next();
  })
  .get("/", validator("query", value => feedbackInput(dashFeedbackFilter, value)), async c =>
    c.json(await listDashFeedback(c.get("services").db, c.req.valid("query"))))
  .post("/", validator("json", value => feedbackInput(surveyInput, value)), async c =>
    c.json(await createFeedback(c.get("services").db, currentAuth(c).user.id, c.req.valid("json")), 201))
  .get("/:id", async c => c.json(await readFeedback(c.get("services").db, feedbackInput(id, c.req.param("id")), currentAuth(c).user.id, true)))
  .patch("/:id", validator("json", value => feedbackInput(feedbackUpdateInput, value)), async c => c.json(await updateFeedback(
    c.get("services").db, currentAuth(c).user.id, feedbackInput(id, c.req.param("id")), c.req.valid("json"),
  )));

import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import { CHAT_MESSAGE_MAX, CHAT_RECIPIENT_QUERY_MAX, CHAT_REQUEST_POLICIES, CHAT_REPORT_REASON_MAX, CHAT_REQUEST_MAX, isChatRecipientQuery } from "@/shared/chat";
import { isPublicChartId } from "@/shared/chart-public-id";
import { isPublicUserId } from "@/shared/user-public-id";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { isRecentLogin } from "../auth/recent-login";
import { listChatReports, readChatReport, resolveChatReport } from "../chat/reports";
import {
  acceptChatRequest, blockChatPeer, createChatRequest, getChatOverview, listChatMessages, markChatRead,
  rejectChatRequest, reportChatMessage, searchChatRecipients, sendChatMessage,
} from "../chat/service";
import { setChatPreference } from "../chat/request-policy";
import { chatChanged } from "../chat/realtime";
import { prepareContentObservation } from "../location/content-profile";
import { dashAccess } from "../services/dash";
import { StorageError, StorageUnavailableError } from "../storage/errors";
import { UUID_PATTERN } from "../uuid";

function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HTTPException(400, { message: "Invalid chat request" });
  return parsed.data;
}

function plainText(max: number) {
  return z.string().max(max * 2).transform(value => value.replace(/\r\n?/gu, "\n").trim())
    .refine(value => value.length > 0 && Array.from(value).length <= max && !/[^\P{Cc}\t\n]|\p{Cs}/u.test(value));
}

const uuid = z.string().regex(UUID_PATTERN).transform(value => value.toLowerCase());
const chartId = z.string().refine(isPublicChartId);
const userId = z.string().refine(isPublicUserId);
const sequence = z.number().int().min(1).max(2147483647);
const cursor = z.string().regex(/^(?:0|[1-9][0-9]{0,9})$/u).transform(Number).pipe(z.number().int().min(0).max(2147483647));
const page = z.object({ after: cursor.optional(), before: cursor.optional() }).strict().refine(input => input.after === undefined || input.before === undefined);
const recipientQuery = z.object({
  q: z.string().max(CHAT_RECIPIENT_QUERY_MAX * 2).trim().refine(isChatRecipientQuery),
}).strict();

function actor(c: Context<AppEnv>) {
  const auth = currentAuth(c);
  const expectedActor = c.req.header("x-astrodx-actor");
  if (expectedActor !== undefined && expectedActor !== auth.user.id) throw new HTTPException(403);
  return auth.user.id;
}

function storage(c: Context<AppEnv>) {
  const ctx = c.get("services").storage;
  if (!ctx) throw new StorageUnavailableError();
  return ctx;
}

async function staff(c: Context<AppEnv>, evidence: boolean) {
  const id = actor(c);
  if (!await dashAccess(c.get("services"), id)) throw new HTTPException(403);
  if (evidence && !isRecentLogin(currentAuth(c).session.createdAt)) throw new StorageError(403, "REAUTH_REQUIRED");
  return id;
}

export const chatRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header("cache-control", "private, no-store");
    c.header("x-robots-tag", "noindex, nofollow");
    actor(c);
    await next();
  })
  .get("/", async c => c.json(await getChatOverview(c.get("services").db, actor(c))))
  .get("/recipients", validator("query", value => parse(recipientQuery, value)), async c => c.json({
    recipients: await searchChatRecipients(c.get("services").db, actor(c), c.req.valid("query").q),
  }))
  .put("/preferences", validator("json", value => parse(z.union([
    z.strictObject({ requestPolicy: z.enum(CHAT_REQUEST_POLICIES) }),
    z.strictObject({ enabled: z.boolean() }),
  ]), value)), async c => {
    const input = c.req.valid("json"), id = actor(c);
    await setChatPreference(storage(c), id, "requestPolicy" in input ? input.requestPolicy : input.enabled);
    chatChanged(id);
    return c.body(null, 204);
  })
  .post("/requests", validator("json", value => parse(z.object({
    recipientPublicId: userId, chartPublicId: chartId.optional(), text: plainText(CHAT_REQUEST_MAX),
  }).strict(), value)), async c => {
    const id = actor(c);
    const thread = await createChatRequest(c.get("services").db, id, c.req.valid("json"), await prepareContentObservation(c, id));
    return c.json({ thread }, 201);
  })
  .post("/threads/:id/accept", async c => {
    await acceptChatRequest(c.get("services").db, actor(c), parse(uuid, c.req.param("id")));
    return c.body(null, 204);
  })
  .post("/threads/:id/reject", async c => {
    await rejectChatRequest(storage(c), actor(c), parse(uuid, c.req.param("id")));
    return c.body(null, 204);
  })
  .get("/threads/:id/messages", validator("query", value => parse(page, value)), async c => c.json(
    await listChatMessages(c.get("services").db, actor(c), parse(uuid, c.req.param("id")), c.req.valid("query")),
  ))
  .post("/threads/:id/messages", validator("json", value => parse(z.object({ clientId: z.uuid(), text: plainText(CHAT_MESSAGE_MAX) }).strict(), value)), async c => {
    const id = actor(c);
    const threadId = parse(uuid, c.req.param("id"));
    const result = await sendChatMessage(c.get("services").db, id, threadId, c.req.valid("json"), await prepareContentObservation(c, id));
    return c.json({ message: result.message }, result.created ? 201 : 200);
  })
  .put("/threads/:id/read", validator("json", value => parse(z.object({ sequence }).strict(), value)), async c => {
    await markChatRead(c.get("services").db, actor(c), parse(uuid, c.req.param("id")), c.req.valid("json").sequence);
    return c.body(null, 204);
  })
  .post("/threads/:id/block", async c => {
    await blockChatPeer(storage(c), actor(c), parse(uuid, c.req.param("id")));
    return c.body(null, 204);
  })
  .post("/threads/:id/report", validator("json", value => parse(z.object({
    messageSequence: sequence, reason: plainText(CHAT_REPORT_REASON_MAX),
  }).strict(), value)), async c => {
    await reportChatMessage(c.get("services").db, actor(c), parse(uuid, c.req.param("id")), c.req.valid("json"));
    return c.body(null, 204);
  });

export const dashChatRoutes = new Hono<AppEnv>()
  .get("/reports", validator("query", value => parse(z.object({ status: z.enum(["pending", "resolved"]).default("pending") }).strict(), value)), async c => {
    await staff(c, false);
    return c.json({ reports: await listChatReports(c.get("services").db, c.req.valid("query").status) });
  })
  .get("/reports/:id", async c => {
    await staff(c, true);
    return c.json({ report: await readChatReport(c.get("services").db, parse(uuid, c.req.param("id"))) });
  })
  .put("/reports/:id", validator("json", value => parse(z.object({ resolution: z.enum(["dismissed", "handled"]) }).strict(), value)), async c => {
    const id = await staff(c, true);
    await resolveChatReport(c.get("services").db, id, parse(uuid, c.req.param("id")), c.req.valid("json").resolution);
    return c.body(null, 204);
  });

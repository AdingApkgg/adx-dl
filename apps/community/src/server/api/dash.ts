import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import { DASH_MEDIA_NOTE_LIMIT, dashMediaKinds, dashMediaNoteFilters, dashMediaSorts } from "@/shared/dash-media";
import { DASH_CHART_SEARCH_LIMIT, dashChartStatuses } from "@/shared/dash-charts";
import { DASH_USER_SEARCH_LIMIT, dashUserQuotaFilters, dashUserStatuses } from "@/shared/dash-users";
import { isPublicChartId } from "@/shared/chart-public-id";
import { dashMedia, dashMediaDetail, saveDashMediaNote } from "../services/dash-media";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { isRecentLogin } from "../auth/recent-login";
import { jsonError } from "../errors";
import { dashAccess, dashOverview, dashUsers, dashCharts, dashPage, dashStatus, moderateChart, setDashChartQuota } from "../services/dash";
import { publicCasMime } from "../storage/public-cas";
import { statsFilters } from "@/shared/community-stats";
import { dashboardStats } from "../services/community-stats";

import { listDashReports, reportFilter, resolveChartReport } from "../services/chart-reports";
import { socialStorage } from "./community-social";
const pageQuery = z.object({ cursor: z.string().optional(), limit: z.string().optional() }).strict();
const chartQuery = pageQuery.extend({
  q: z.string().trim().max(DASH_CHART_SEARCH_LIMIT).refine(q => !q.includes("\0")).optional(),
  status: z.enum(dashChartStatuses).optional(),
});
const validateChartQuery = validator("query", (value, c) => {
  const parsed = chartQuery.safeParse(value);
  if (!parsed.success) return jsonError(c, 400, "BAD_REQUEST", "Invalid chart filter");
  dashPage(parsed.data);
  return parsed.data;
});
const usersQuery = pageQuery.extend({
  q: z.string().trim().max(DASH_USER_SEARCH_LIMIT).refine(q => !q.includes("\0")).optional(),
  status: z.enum(dashUserStatuses).optional(),
  quota: z.enum(dashUserQuotaFilters).optional(),
});
const validateUsersQuery = validator("query", (value, c) => {
  const parsed = usersQuery.safeParse(value);
  if (!parsed.success) return jsonError(c, 400, "BAD_REQUEST", "Invalid user filter");
  return parsed.data;
});
const mediaPageQuery = z.object({ page: z.string().regex(/^[1-9][0-9]{0,7}$/u).optional() }).strict();
const mediaQuery = mediaPageQuery.extend({
  q: z.string().trim().max(160).refine(q => !q.includes("\0")).optional(),
  kind: z.enum(dashMediaKinds).optional(),
  sort: z.enum(dashMediaSorts).optional(),
  notes: z.enum(dashMediaNoteFilters).optional(),
});
const validateMediaQuery = validator("query", (value, c) => {
  const parsed = mediaQuery.safeParse(value);
  return parsed.success ? parsed.data : jsonError(c, 400, "BAD_REQUEST", "Invalid media filter");
});
const validateMediaPage = validator("query", (value, c) => {
  const parsed = mediaPageQuery.safeParse(value);
  return parsed.success ? parsed.data : jsonError(c, 400, "BAD_REQUEST", "Invalid page");
});
const validateMediaKey = validator("param", (value, c) =>
  /^[a-f0-9]{64}\.[a-z0-9]{2,5}$/u.test(value.key) && publicCasMime(value.key)
    ? { key: value.key } : jsonError(c, 404, "NOT_FOUND", "Media not found"));
const validateMediaNote = validator("json", (value, c) => {
  const parsed = z.object({
    note: z.string().trim().max(DASH_MEDIA_NOTE_LIMIT).refine(note => !note.includes("\0")),
  }).strict().safeParse(value);
  return parsed.success ? parsed.data : jsonError(c, 400, "BAD_REQUEST", "Invalid media note");
});
const validateQuota = validator("json", (value, c) => {
  const parsed = z.object({ quotaBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable() }).strict().safeParse(value);
  return parsed.success ? parsed.data : jsonError(c, 400, "BAD_REQUEST", "Invalid chart quota");
});
const moderation = z.object({
  expectedRevision: z.number().int().min(1).max(2147483647),
  reason: z.string().trim().refine(value => [...value].length >= 1 && [...value].length <= 500),
}).strict();
export const dashRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    const auth = currentAuth(c);
    if (!await dashAccess(c.get("services"), auth.user.id)) return jsonError(c, 403, "FORBIDDEN", "Forbidden");
    c.header("cache-control", "private, no-store");
    await next();
  })
  .get("/access", async c => {
    const access = await dashAccess(c.get("services"), currentAuth(c).user.id);
    return access ? c.json(access) : jsonError(c, 403, "FORBIDDEN", "Forbidden");
  })
  .get("/overview", async c => c.json(await dashOverview(c.get("services").db)))
  .get("/stats", validator("query", (value, c) => {
    const parsed = statsFilters.safeParse(value);
    return parsed.success ? parsed.data : jsonError(c, 400, "BAD_REQUEST", "Invalid statistics period");
  }), async c => {
    const { days, sort } = c.req.valid("query");
    return c.json(await dashboardStats(c.get("services").db, Number(days ?? "30"), sort ?? "downloads"));
  })
  .get("/users", validateUsersQuery, async c => {
    const services = c.get("services");
    const { cursor, limit, ...filters } = c.req.valid("query");
    return c.json(await dashUsers(services.db, dashPage({ cursor, limit }), Boolean(services.storage?.publicCas), filters));
  })
  .put("/users/:publicId/quota", validateQuota, async c => {
    const publicId = c.req.param("publicId");
    if (!isPublicChartId(publicId)) return jsonError(c, 404, "NOT_FOUND", "User not found");
    const row = await setDashChartQuota(c.get("services").db, publicId, c.req.valid("json").quotaBytes);
    return row ? c.json(row) : jsonError(c, 404, "NOT_FOUND", "User not found");
  })
  .get("/charts", validateChartQuery, async c => {
    const { cursor, limit, ...filters } = c.req.valid("query");
    return c.json(await dashCharts(c.get("services").db, dashPage({ cursor, limit }), filters));
  })
  .get("/media", validateMediaQuery, async c => {
    const { page, ...filter } = c.req.valid("query");
    return c.json(await dashMedia(c.get("services").db, { ...filter, page: Number(page ?? 1) }));
  })
  .get("/media/:key", validateMediaKey, validateMediaPage, async c => {
    const { key } = c.req.valid("param");
    const row = await dashMediaDetail(c.get("services").db, key, Number(c.req.valid("query").page ?? 1));
    return row ? c.json(row) : jsonError(c, 404, "NOT_FOUND", "Media not found");
  })
  .put("/media/:key/note", validateMediaKey, validateMediaNote, async c => {
    const { key } = c.req.valid("param");
    const row = await saveDashMediaNote(c.get("services").db, key, c.req.valid("json").note);
    return row ? c.json(row) : jsonError(c, 404, "NOT_FOUND", "Media not found");
  })
  .get("/status", async c => c.json(await dashStatus(c.get("services"))))
  .get("/reports", async c => { const ticket=c.req.query("ticket");if(ticket&&!z.string().uuid().safeParse(ticket).success)return jsonError(c,400,"BAD_REQUEST","Invalid report");return c.json(await listDashReports(socialStorage(c), reportFilter(c.req.query("status")), {
    cursor: c.req.query("cursor"), ...(c.req.query("limit") !== undefined ? { limit: Number(c.req.query("limit")) } : {}),
  },ticket));})
  .post("/reports/:id/resolution", validator("json", (value, c) => {
    const parsed = z.object({ status: z.enum(["dismissed", "actioned"]), note: z.string().max(1000) }).strict().safeParse(value);
    return parsed.success ? parsed.data : jsonError(c, 400, "BAD_REQUEST", "Invalid resolution");
  }), async c => {
    const auth = currentAuth(c);
    if (!isRecentLogin(auth.session.createdAt)) return jsonError(c, 403, "REAUTH_REQUIRED", "Sign in again to continue");
    const access = await dashAccess(c.get("services"), auth.user.id);
    if (!access) return jsonError(c, 403, "FORBIDDEN", "Forbidden");
    return c.json(await resolveChartReport(socialStorage(c), { id: auth.user.id, publicId: access.publicId }, c.req.param("id"), c.req.valid("json")));
  })
  .post("/charts/:id/moderation", validator("json", (value, c) => {
    const parsed = moderation.safeParse(value);
    return parsed.success ? parsed.data : jsonError(c, 400, "BAD_REQUEST", "Invalid moderation request");
  }), async c => {
    const auth = currentAuth(c);
    if (!isRecentLogin(auth.session.createdAt)) return jsonError(c, 403, "REAUTH_REQUIRED", "Sign in again to continue");
    const services = c.get("services");
    const access = await dashAccess(services, auth.user.id);
    if (!access) return jsonError(c, 403, "FORBIDDEN", "Forbidden");
    if (!services.storage) return jsonError(c, 503, "STORAGE_UNAVAILABLE", "Storage unavailable");
    return c.json(await moderateChart(services.storage, { id: auth.user.id, publicId: access.publicId }, c.req.param("id"), c.req.valid("json")));
  });

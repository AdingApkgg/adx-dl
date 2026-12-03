import { dashAccess } from "../services/dash";
import { eq } from "drizzle-orm";
import { profiles, storageJournalProgress, user as accounts, userPublicIds } from "../db/schema";
import { awaitChartJournal as awaitIdentityJournal } from "../charts/publication-journal";
import { notifyCurrentUserAvatar } from "../storage/deletion";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";

import { parseBio } from "@/shared/bio";
import { EMPTY_LIVE_LOCATION, hasVisibleLiveProfile, PROFILE_LOCATION_PRECISIONS } from "@/shared/live-profile";
import { describeError } from "@/shared/describe-error";
import { parseNickname } from "@/shared/nickname";

import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { isRecentLogin } from "../auth/recent-login";
import { jsonError } from "../errors";
import { listLogins, listSessions, revokeOtherSessions, revokeSession } from "../services/account";
import {
  getLiveProfilePreferences, getMyProfile, liveProfileColumns, liveProfileSettings, type ProfileUpdate, updateMyProfile,
} from "../services/profile";
import { liveProfilePublishInput, makeLiveProfile } from "../location/live-profile";
import { cancelDeletion, requestDeletion } from "../services/user-deletion";
import { UUID_PATTERN } from "../uuid";

// 请求体的形状，只看类型。长度规则（昵称 1 到 24 个字符、简介最多 300 个字符）在 parseNickname、parseBio：
// 这里不设长度上限，超长的值才会走到它们，得到 NICKNAME_INVALID、BIO_TOO_LONG。请求体的总大小由 app.ts 里
// /api/v1/* 的 bodyLimit 限制。
const profilePatch = z.object({
  name: z.string().optional(),
  bio: z.string().optional(),
  liveProfile: z.strictObject({
    country: z.boolean().optional(),
    os: z.boolean().optional(),
    browser: z.boolean().optional(),
    precision: z.enum(PROFILE_LOCATION_PRECISIONS).optional(),
  }).optional(),
  onboarded: z.literal(true).optional(),
});

const ipLocationRequest = z.strictObject({});

const deletionRequest = z.object({
  /** 同时删除自己发布的内容；不勾时内容匿名保留（spec 第 10.6 节）。 */
  deleteContent: z.boolean(),
  /** 用户照着输入的自己的用户 id，防手滑。不设长度上限（同 profilePatch）：超长的得到 DELETION_CONFIRM_MISMATCH。 */
  confirmId: z.string(),
});

// /api/v1/me 下的接口都要求登录。必须链式定义：Hono RPC 从返回类型推导每个接口。
export const meRoutes = new Hono<AppEnv>()
  // 先确认已登录，再校验请求体：没登录的请求一律 401，不管请求体对不对。
  .use(async (c, next) => {
    currentAuth(c);
    await next();
  })
  .get("/", async (c) => {
    const { user } = currentAuth(c);
    const services = c.get("services");
    const [identity] = await services.db.select({
      publicId: userPublicIds.publicId, journalSequence: userPublicIds.journalSequence,
      exportedSequence: storageJournalProgress.exportedSequence,
      ...liveProfileColumns,
    }).from(accounts)
      .leftJoin(userPublicIds, eq(userPublicIds.userId, accounts.id))
      .leftJoin(profiles, eq(profiles.userId, accounts.id))
      .leftJoin(storageJournalProgress, eq(storageJournalProgress.id, "global"))
      .where(eq(accounts.id, user.id));
    if (identity && (identity.journalSequence ?? 0) > (identity.exportedSequence ?? 0) && services.storage)
      await awaitIdentityJournal(services.storage, identity.journalSequence ?? 0);
    return c.json({
      isAdmin: Boolean(await dashAccess(services, user.id)),
      id: user.id,
      publicId: identity?.publicId?.toString() ?? null,
      name: user.name,
      image: user.image ?? null,
      status: user.status,
      createdAt: user.createdAt,
      liveProfile: liveProfileSettings(identity),
      // 注销提示页用它算剩下几天、判断还能不能撤销；不在注销中时是 null。
      deletionPurgeAt: user.deletionPurgeAt ?? null,
    });
  })
  .get("/profile", async (c) => {
    const { user } = currentAuth(c);
    const profile = await getMyProfile(c.get("services").db, user.id);
    if (!profile) {
      return jsonError(c, 404, "NOT_FOUND", "User not found");
    }
    return c.json({ ...profile, ...(c.get("services").storage?.publicCas ? { compactAvatar: true } : {}) });
  })
  .post(
    "/profile/location/ip",
    validator("json", (value, c) => {
      if (!ipLocationRequest.safeParse(value).success || new URL(c.req.url).search !== "") {
        return jsonError(c, 400, "BAD_REQUEST", "IP location does not accept request parameters");
      }
      return {};
    }),
    async (c) => {
      const ip = c.get("locationClientIp");
      const location = ip ? await c.get("services").ipCountryLookup?.(ip) : null;
      return c.json(location ?? EMPTY_LIVE_LOCATION, 200, { "Cache-Control": "private, no-store" });
    }
  )
  .post(
    "/profile/live",
    validator("header", (headers, c) => {
      const actor = currentAuth(c).user.id;
      if (headers["x-astrodx-actor"] !== actor) {
        return jsonError(c, 403, "FORBIDDEN", "Account changed");
      }
      return { "x-astrodx-actor": actor };
    }),
    validator("json", (value, c) => {
      const parsed = liveProfilePublishInput.safeParse(value);
      return parsed.success ? parsed.data : jsonError(c, 400, "BAD_REQUEST", "Invalid live profile update");
    }),
    async (c) => {
      const id = c.req.valid("header")["x-astrodx-actor"];
      const { db, liveProfile, ipCountryLookup } = c.get("services");
      if (!liveProfile) return c.body(null, 204);
      const prefs = await getLiveProfilePreferences(db, id);
      if (!prefs || !hasVisibleLiveProfile(prefs.settings)) return c.body(null, 204);
      const { gpsCountryCode } = c.req.valid("json");
      const ip = c.get("locationClientIp");
      let location = EMPTY_LIVE_LOCATION;
      if (prefs.settings.country) {
        if (gpsCountryCode) location = { ...EMPTY_LIVE_LOCATION, countryCode: gpsCountryCode };
        else if (ip) location = await ipCountryLookup?.(ip) ?? EMPTY_LIVE_LOCATION;
      }
      const value = makeLiveProfile(location, c.req.header("user-agent"), prefs.settings);
      await liveProfile.store(id, prefs.revision, value);
      return c.body(null, 204);
    }
  )
  // 编辑个人资料或标记已看过引导页。没给的字段不动。
  .patch(
    "/profile",
    validator("json", (value, c) => {
      const parsed = profilePatch.safeParse(value);
      if (!parsed.success) {
        return jsonError(c, 400, "BAD_REQUEST", "Invalid profile update");
      }
      const update: ProfileUpdate = {};
      if (parsed.data.name !== undefined) {
        const name = parseNickname(parsed.data.name);
        if (name === null) {
          return jsonError(c, 400, "NICKNAME_INVALID", "Nicknames need 1 to 24 characters");
        }
        update.name = name;
      }
      if (parsed.data.bio !== undefined) {
        const bio = parseBio(parsed.data.bio);
        if (bio === null) {
          return jsonError(c, 400, "BIO_TOO_LONG", "Bios can have at most 300 characters");
        }
        update.bio = bio;
      }
      if (parsed.data.liveProfile && Object.keys(parsed.data.liveProfile).length > 0) {
        update.liveProfile = parsed.data.liveProfile;
      }
      if (parsed.data.onboarded) {
        update.onboarded = true;
      }
      return update;
    }),
    async (c) => {
      const { user } = currentAuth(c);
      const { db } = c.get("services");
      await updateMyProfile(db, user.id, c.req.valid("json"));
      const profile = await getMyProfile(db, user.id);
      if (!profile) {
        return jsonError(c, 404, "NOT_FOUND", "User not found");
      }
      return c.json({ ...profile, ...(c.get("services").storage?.publicCas ? { compactAvatar: true } : {}) });
    }
  )
  // 发起注销（spec 第 10.6 节）：敏感操作，要求 10 分钟内刚登录过；还要照着输入自己的用户 id。
  .post(
    "/deletion",
    validator("json", (value, c) => {
      const parsed = deletionRequest.safeParse(value);
      if (!parsed.success) {
        return jsonError(c, 400, "BAD_REQUEST", "Invalid deletion request");
      }
      return parsed.data;
    }),
    async (c) => {
      const { user, session } = currentAuth(c);
      if (!isRecentLogin(session.createdAt)) {
        return jsonError(c, 403, "REAUTH_REQUIRED", "Sign in again to continue");
      }
      const { deleteContent, confirmId } = c.req.valid("json");
      if (confirmId !== user.id) {
        const [identity] = await c.get("services").db.select({ publicId: userPublicIds.publicId })
          .from(userPublicIds).where(eq(userPublicIds.userId, user.id));
        if (confirmId !== identity?.publicId.toString())
          return jsonError(c, 400, "DELETION_CONFIRM_MISMATCH", "Type your user ID to confirm");
      }
      const services = c.get("services");
      const result = await requestDeletion(
        { db: services.db, boss: services.boss, handlers: services.deletionHandlers },
        user.id,
        { deleteContent }
      );
      if (result.status === "not_active") {
        return jsonError(c, 403, "ACCOUNT_PENDING_DELETION", "This account is scheduled for deletion");
      }
      if (result.status === "conflict") {
        return jsonError(c, 409, "DELETION_CONFLICT", "A deletion is already being processed");
      }
      services.roomChanged?.();
      // 会话已经在事务里删掉了；事务提交之后再让 Better Auth 发出清掉会话 Cookie 的 Set-Cookie（它不要求
      // 会话还在）。这一步出错不改变结果：注销已经生效，会话行也已经删光，照常返回 200，错误记进日志。
      // 只是响应里没有清除头，浏览器会留着一个不对应任何会话的 Cookie（这次请求恰好要续期的话，是
      // sessionContext 补上的续期头设的那个），服务端不认它。
      const signedOut = await services.auth.api
        .signOut({ headers: c.req.raw.headers, returnHeaders: true })
        .catch((error: unknown) => {
          services.log.error("deletion_sign_out_failed", { userId: user.id, ...describeError(error) });
          return null;
        });
      for (const cookie of signedOut?.headers.getSetCookie() ?? []) {
        c.header("set-cookie", cookie, { append: true });
      }
      // signedOut：这个会话已经失效。App（Bearer）不认 Cookie，看到它就丢掉自己存的令牌。
      return c.json({ purgeAt: result.purgeAt.toISOString(), signedOut: true as const });
    }
  )
  // 撤销注销：冷静期内、还没到清除时间才行（清除任务可能已经开始了）。账号本来就是正常状态（上一次撤销的响应丢了
  // 重试，或者另一个标签页已经撤销）也返回 200：结果和撤销成功一样，不能对用户说"冷静期已经结束"。
  .delete("/deletion", async (c) => {
    const { user } = currentAuth(c);
    const services = c.get("services");
    const result = await cancelDeletion({ ...services, handlers: services.deletionHandlers }, user.id);
    if (result === "not_cancellable") {
      return jsonError(c, 409, "DELETION_NOT_CANCELLABLE", "This deletion can no longer be cancelled");
    }
    if (result === "cancelled") services.roomChanged?.();
    if (services.storage) await notifyCurrentUserAvatar(services.storage, user.id);
    return c.json({ status: "active" as const });
  })
  .get("/logins", async (c) => {
    const { user } = currentAuth(c);
    return c.json(await listLogins(c.get("services").db, user.id));
  })
  .get("/sessions", async (c) => {
    const { user, session } = currentAuth(c);
    return c.json({ sessions: await listSessions(c.get("services").db, user.id, session.id) });
  })
  // 踢下线（spec 第 10.4 节）：敏感操作，要求 10 分钟内刚登录过。
  .delete("/sessions/:id", async (c) => {
    const { user, session } = currentAuth(c);
    if (!isRecentLogin(session.createdAt)) {
      return jsonError(c, 403, "REAUTH_REQUIRED", "Sign in again to continue");
    }
    // uuid 不分大小写，而 session.id 在库里是小写：先转成小写，大写的当前会话 id 才绕不过下面的比较。
    const id = c.req.param("id").toLowerCase();
    if (id === session.id) {
      return jsonError(c, 400, "CURRENT_SESSION", "Sign out to end the current session");
    }
    if (!UUID_PATTERN.test(id) || !(await revokeSession(c.get("services").db, user.id, id))) {
      return jsonError(c, 404, "NOT_FOUND", "Session not found");
    }
    return c.json({ ok: true as const });
  })
  .post("/sessions/revoke-others", async (c) => {
    const { user, session } = currentAuth(c);
    if (!isRecentLogin(session.createdAt)) {
      return jsonError(c, 403, "REAUTH_REQUIRED", "Sign in again to continue");
    }
    return c.json({ revoked: await revokeOtherSessions(c.get("services").db, user.id, session.id) });
  });

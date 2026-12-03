import type { PgBoss } from "pg-boss";

import type { Logger } from "@/shared/log";

import type { Auth } from "../auth/auth";
import type { Db } from "../db/client";
import type { LoginOptions } from "./login-options";
import type { DeletionHandler } from "./user-deletion";

// /api/v1 的接口通过请求上下文拿到的依赖（createApp 挂的中间件负责设置）。
// 路由定义保持模块级的常量，Hono RPC 的类型推导才不受影响。
export type ApiServices = {
  /** Task11 supplies validated role runtime; ordinary pages need no storage config. */
  storage?: import("../storage/contracts").StorageContext;
  db: Db;
  ipCountryLookup?: import("../location/ip-country").IpCountryLookup;
  liveProfile?: import("../location/live-profile").LiveProfileService;
  presence?: import("../presence/service").PresenceService;
  adminPublicIds?: readonly string[];
  roomChanged?: () => void;
  publicB2VerifiedArchives?: ReadonlySet<string>;
  publicCas?: import("../storage/public-cas").PublicCasStore;
  dashChecks?: Record<string, () => Promise<void>>;
  /** pg-boss 的发送端。第一次调用时才启动（失败的启动不缓存），所以是返回 Promise 的函数。 */
  boss: () => Promise<PgBoss>;
  loginOptions: () => Promise<LoginOptions>;
  napcatObservation?: () => Promise<import("@/shared/napcat").NapcatObservation>;
  /** 注销处理器（线上是 DELETION_HANDLERS；测试里换成假的）。 */
  deletionHandlers: readonly DeletionHandler[];
  /** Better Auth 实例：createApp 从 AppDeps.auth 放进来，调用方不用再传一遍。 */
  auth: Auth;
  /** 日志：createApp 从 AppDeps.log 放进来。出了错也不影响响应的那类失败要记在这里，不能悄悄吞掉。 */
  log: Logger;
};

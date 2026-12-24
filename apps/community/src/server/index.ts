import { serve, type ServerType, upgradeWebSocket } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Context } from "hono";
import type { Socket } from "node:net";
import { createStorageContext } from "./storage/runtime";
import { assertLegacyStorageCanStop } from "./storage/legacy-offline";
import { publicCasFromEnv } from "./storage/public-cas";
import { createStorageIOTracker } from "./storage/maintenance";
import { startStorageRole, assertMediaProcess } from "./storage/runtime-role";
import { superviseStorageRole } from "./storage/process-supervision";
import { createMediaDrain } from "./storage/drain";
import { STORAGE_QUEUES } from "./jobs/queues";
import { assertNormalStorageStartup } from "../../ops/backup/restore";
import { createRequestHandler, RouterContextProvider } from "react-router";
import { WebSocketServer } from "ws";

import { describeError } from "@/shared/describe-error";
import { createLogger } from "@/shared/log";
import { makeQueryClient } from "@/shared/query-client";
import { apiContext, queryClientContext, requestMetaContext } from "@/shared/router-context";

import { createApp } from "./app";
import type { AppEnv } from "./app-env";
import { createAuth } from "./auth/auth";
import { createEmailCodeSender } from "./auth/email-code-sender";
import { limitGoogleTokenExchange } from "./auth/google-timeout";
import { createRedisQqCodeStore } from "./auth/qq/codes";
import { createQqHasher } from "./auth/qq/hasher";
import { createConsoleSender } from "./auth/qq/sender";
import { createTurnstileVerifier } from "./auth/turnstile";
import { getDb, pingDb } from "./db/client";
import { parseEnv } from "./env";
import { createPublicServer } from "./http-server";
import { createInProcessApi } from "./in-process-api";
import { createIpCountryLookup } from "./location/ip-country";
import { assertQueueExists, getSender, stopSender } from "./jobs/boss";
import { USER_PURGE_QUEUE, MEDIA_PURGE_QUEUE } from "./jobs/queues";
import { createRedisRateLimitStore } from "./middleware/rate-limit";
import { createOneBotClient } from "./napcat/client";
import { createNapcatSender } from "./napcat/sender";
import { readNapcatObservation } from "./napcat/health";
import { createRedisPresence } from "./presence/service";
import { connectRedis, getRedis, pingRedis } from "./redis/client";
import { createLoginOptions } from "./services/login-options";
import { DELETION_HANDLERS } from "./services/user-deletion";
import { throttledErrorLog } from "./throttled-log";
import { CHAT_HEARTBEAT_MS } from "@/shared/chat";
import { ROOM_HEARTBEAT_MS } from "@/shared/room";
import { chatLiveEvents } from "./chat/live";
import { chatRealtime } from "./chat/realtime";
import { createRoomBus } from "./room/bus";
import { createRoomLive } from "./room/live";
import { currentAuth } from "./auth/mount";

// 开发时每个请求从 Vite 取最新的路由模块，生产构建只初始化一次。
const loadBuild = () => import("virtual:react-router/server-build");
const render = import.meta.env.DEV
  ? createRequestHandler(loadBuild, "development")
  : createRequestHandler(await loadBuild(), "production");

await assertNormalStorageStartup();
const env = parseEnv(process.env);
const log = createLogger();
const { db, pool } = getDb(env.databaseUrl, {
  onPoolError: (error) => log.error("pg_pool_error", describeError(error)),
});
const redis = getRedis(env.redisUrl);
await connectRedis(redis, log);
const rateLimitStore = createRedisRateLimitStore(redis);
const roomLive = createRoomLive(db);
const roomBus = createRoomBus({ url: env.redisUrl, publisher: redis, origin: env.publicOrigin, changed: roomLive.changed,
  onError: throttledErrorLog(log, "room_pubsub_error") });

// pg-boss 的发送端：用到时才启动，失败不缓存。这里先启动一次，只为让配置问题（比如迁移还没跑）尽早出现在日志里。
const getBoss = () => getSender(env.databaseUrl, (error) => log.error("pgboss_error", describeError(error)));
void getBoss().catch((error) => log.error("pgboss_start_failed", describeError(error)));

const verifyTurnstile = createTurnstileVerifier({
  secretKey: env.turnstile.secretKey,
  expectedHostname: new URL(env.publicOrigin).hostname,
  log,
});
const qqSender =
  env.qq.sender === "napcat"
    ? createNapcatSender(createOneBotClient({ httpUrl: env.qq.httpUrl, accessToken: env.qq.accessToken }), log)
    : createConsoleSender();

const auth = createAuth({
  db,
  log,
  publicOrigin: env.publicOrigin,
  secret: env.betterAuthSecret,
  google: env.google,
  awmc: env.awmc,
  emailLogin: env.emailLogin ? {
    codes: createRedisQqCodeStore({ redis, limits: rateLimitStore, prefix: "email:code:", limitPrefix: "email" }),
    send: createEmailCodeSender(env.emailLogin),
  } : undefined,
  rateLimitStore,
  rateLimitEnabled: env.nodeEnv === "production",
  verifyTurnstile,
  qq: {
    codes: createRedisQqCodeStore({ redis, limits: rateLimitStore }),
    sender: qqSender,
    hasher: createQqHasher(env.qqCodeHmacKey),
  },
});
// 换 Google 令牌这一步加上超时（原因写在 google-timeout.ts）。
await limitGoogleTokenExchange(auth);

const tracker = createStorageIOTracker();
const controller = new AbortController();
const publicCas = publicCasFromEnv(process.env, db);
const storage = { ...createStorageContext({db,boss:getBoss,log,role:"web",tracker,signal:controller.signal}), publicCas };
if (storage.legacyOffline) {
  if (!publicCas) throw new Error("STORAGE_PUBLIC_CAS_CONFIG_REQUIRED");
  await assertLegacyStorageCanStop(db);
}
if(storage.config.role!=="web") throw new Error("STORAGE_WEB_REQUIRED");
const mediaDrain = createMediaDrain({db,secret:storage.config.internalMediaSecret});
const role = await startStorageRole({databaseUrl:env.databaseUrl,role:"web",tracker});
let internalServer: ServerType | undefined;
let chatHeartbeat: ReturnType<typeof setInterval> | undefined;
let roomHeartbeat: ReturnType<typeof setInterval> | undefined;
const sockets = new Set<Socket>();
const observe = (server: ServerType) => {
 server.on("connection",socket=>{sockets.add(socket);socket.once("close",()=>sockets.delete(socket));});
};
let stopping: Promise<void> | undefined;
export function shutdown(): Promise<void> {
 if (stopping) return stopping;
 stopping = (async () => {
 tracker.pause();controller.abort();mediaDrain.shutdown();
 if (chatHeartbeat) clearInterval(chatHeartbeat);
 if (roomHeartbeat) clearInterval(roomHeartbeat);
 roomBus.stop();
 const closedChatSockets = chatRealtime.stop();
 const closedRoomSockets = roomLive.stop();
 if (closedChatSockets || closedRoomSockets) await Bun.sleep(150);
 const closed=[publicServer,internalServer].map(server=>server ? new Promise<void>(resolve=>server.close(()=>resolve())) : Promise.resolve());
 for(const socket of sockets)socket.destroy();
 await Promise.all(closed);
 await tracker.pauseAndDrain(AbortSignal.timeout(30000));
 await role.stop();
 redis.close();await stopSender();await pool.end();
 })();
 return stopping;
}
superviseStorageRole(role.failure, shutdown, 35000);

const app = createApp({
  mediaDrain,
  chatUpgrade: upgradeWebSocket(c => chatLiveEvents(currentAuth(c as Context<AppEnv>), db)),
  roomUpgrade: upgradeWebSocket(c => roomLive.events(currentAuth(c as Context<AppEnv>))),
  log,
  isProduction: env.nodeEnv === "production",
  publicOrigin: env.publicOrigin,
  umamiInternalUrl: env.umami?.internalUrl ?? null,
  checks: {
    db: () => pingDb(db),
    storage: () => storage.legacyOffline ? assertLegacyStorageCanStop(db) : storage.driver.ready(AbortSignal.timeout(1800)),
    media: () => assertMediaProcess(env.databaseUrl),
    runtime: async () => role.ready(),
    redis: () => pingRedis(redis),
    // 部署脚本轮询 /readyz：pg-boss 的表或 user.purge 队列不在（迁移没跑），这里就是 fail。
    jobs: async () => {
      const boss = await getBoss();
      await assertQueueExists(boss, USER_PURGE_QUEUE);
      await assertQueueExists(boss, MEDIA_PURGE_QUEUE);
      for(const {name} of STORAGE_QUEUES) await assertQueueExists(boss,name);
    },
  },
  rateLimitStore,
  auth,
  services: {
    adminPublicIds: env.adminPublicIds,
    roomChanged: roomBus.changed,
    publicB2VerifiedArchives: env.publicB2VerifiedArchives,
    ipCountryLookup: createIpCountryLookup(),
    presence: createRedisPresence({ redis, origin: env.publicOrigin, secret: env.betterAuthSecret }),
    publicCas,
    storage,
    db,
    boss: getBoss,
    napcatObservation: () => env.qq.sender === "napcat" ? readNapcatObservation(redis)
      : Promise.resolve({ state: "disabled", checkedAt: null, changedAt: null, failure: null }),
    loginOptions: createLoginOptions({
      turnstileSiteKey: env.turnstile.siteKey,
      awmc: Boolean(env.awmc),
      email: Boolean(env.emailLogin),
      totp: true,
      qq: env.qq,
      redis,
      onRedisError: throttledErrorLog(log, "login_options_redis_error"),
    }),
    deletionHandlers: DELETION_HANDLERS,
  },
});

// 开发时 Vite 先处理静态资源。只给实际命中的文件设置公共缓存，避免覆盖页面、跳转或 .data 的缓存策略。
if (import.meta.env.PROD) {
  const staticFiles = serveStatic<AppEnv>({ root: "./build/client" });
  app.use("*", async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
    const response = await staticFiles(c, next);
    if (response?.ok) {
      const hashed = /^\/assets\/[^/]+-[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(c.req.path);
      response.headers.set("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "public, max-age=3600");
    }
    return response;
  });
}

// 必须返回 RouterContextProvider：React Router 8 用 instanceof 检查。
// 在我们的中间件都跑过之后才调用，所以请求 ID、nonce、访客 IP 都已经有了。
function getLoadContext(c: Context<AppEnv>) {
  const requestId = c.get("requestId");
  const context = new RouterContextProvider();
  context.set(requestMetaContext, {
    requestId,
    nonce: c.get("secureHeadersNonce"),
    origin: env.publicOrigin,
    umamiWebsiteId: env.umami?.websiteId ?? null,
    publicContactEmail: env.publicContactEmail,
  });
  // 进程内请求收到的 Set-Cookie（会话续期）先收在这里，createApp 里的中间件再补到页面响应上。
  const setCookies: string[] = [];
  c.set("inProcessSetCookies", setCookies);
  context.set(
    apiContext,
    createInProcessApi(
      app,
      c.req.raw,
      { origin: env.publicOrigin, requestId, clientIp: c.get("clientIp") },
      (cookie) => setCookies.push(cookie)
    )
  );
  context.set(queryClientContext, makeQueryClient());
  return context;
}
app.all("*", (c) => render(c.req.raw, getLoadContext(c)));

// 开发时 Vite 把请求交给同一个 Node 适配器，不再开第二个对外端口。
// 不要默认导出 app.fetch，否则 Bun CLI 也会启动监听。
export const publicServer = createPublicServer(app.fetch, {
  server: new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false }),
});
if (import.meta.env.PROD) {
  observe(publicServer);
  publicServer.listen(env.port, env.host);
}
chatHeartbeat = setInterval(() => { void chatRealtime.heartbeat(); }, CHAT_HEARTBEAT_MS);
chatHeartbeat.unref();
roomHeartbeat = setInterval(roomLive.heartbeat, ROOM_HEARTBEAT_MS);
roomHeartbeat.unref();
internalServer = serve({
  hostname: env.host,
  port: Number(process.env.STORAGE_INTERNAL_PORT ?? 3001),
  overrideGlobalObjects: false,
  fetch: request => mediaDrain.handle(request),
});
observe(internalServer);
process.once("SIGTERM",()=>void shutdown());
process.once("SIGINT",()=>void shutdown());

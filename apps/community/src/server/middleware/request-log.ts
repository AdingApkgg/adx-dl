import type { MiddlewareHandler } from "hono";

import type { Logger } from "@/shared/log";

import type { AppEnv } from "../app-env";

export function requestLogPath(path: string): string {
  return path.replace(/^(\/api\/v1\/(?:me\/chat\/threads|dash\/chat\/reports))\/[^/]+/u, "$1/:id");
}

const profileCapturePath = /^\/api\/v1\/me\/profile\/(?:observation|location\/ip)$/u;

export function requestLog(log: Logger): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const started = performance.now();
    await next();
    // 只记路径不记查询串：以后查询串里可能出现令牌、验证码。
    log.info("request", {
      requestId: c.get("requestId"),
      method: c.req.method,
      path: requestLogPath(c.req.path),
      status: c.res.status,
      ms: Math.round(performance.now() - started),
      ...(!profileCapturePath.test(c.req.path) ? { ip: c.get("clientIp") } : {}),
    });
  };
}

import type { MiddlewareHandler } from "hono";

import type { Logger } from "@/shared/log";

import { isInProcessRequest } from "../in-process-api";
import type { AppEnv } from "../app-env";

export function requestLogPath(path: string): string {
  return path.replace(/^(\/api\/v1\/(?:me\/chat\/threads|dash\/chat\/reports))\/[^/]+/u, "$1/:id");
}

const profileCapturePath = /^\/api\/v1\/me\/profile\/(?:observation|location\/ip)$/u;

export function requestLog(log: Logger): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const started = performance.now();
    await next();
    const elapsed = performance.now() - started;
    const contentType = c.res.headers.get("content-type") ?? "";
    if (!isInProcessRequest(c) && (c.req.method === "GET" || c.req.method === "HEAD")
        && (/^(?:text\/(?:html|x-script)|application\/json)(?:;|$)/i.test(contentType))) {
      c.header("Server-Timing", `app;dur=${elapsed.toFixed(1)}`, { append: true });
    }
    // 只记路径不记查询串：以后查询串里可能出现令牌、验证码。
    log.info("request", {
      requestId: c.get("requestId"),
      method: c.req.method,
      path: requestLogPath(c.req.path),
      status: c.res.status,
      ms: Math.round(elapsed),
      ...(!profileCapturePath.test(c.req.path) ? { ip: c.get("clientIp") } : {}),
    });
  };
}

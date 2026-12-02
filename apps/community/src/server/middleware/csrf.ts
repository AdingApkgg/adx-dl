import type { MiddlewareHandler } from "hono";
import { COMPACT_AVATAR_UPLOAD_PATH } from "@/shared/avatar";

import { isUploadPartRequest } from "../storage/parts";
import { jsonError } from "../errors";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isMultipartUploadRequest(method: string, path: string) {
  return method === "POST" && (path === COMPACT_AVATAR_UPLOAD_PATH || path === "/api/v1/me/charts/publish");
}

// 不用 hono/csrf：它只检查表单类的 Content-Type，对 JSON 请求直接放行，也不看
// Sec-Fetch-Site。这里的规则见 spec 第 8.1 节第 10 条。
export function csrfGuard({ publicOrigin }: { publicOrigin: string }): MiddlewareHandler {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) {
      await next();
      return;
    }
    if (/^Bearer\s/i.test(c.req.header("authorization") ?? "")) {
      await next();
      return;
    }

    const contentType = c.req.header("content-type") ?? "";
    const part = isUploadPartRequest(c.req.method, c.req.path);
    const multipart = isMultipartUploadRequest(c.req.method, c.req.path);
    const accepted = part ? /^application\/octet-stream(\s*;|$)/i
      : multipart ? /^multipart\/form-data\s*;/i : /^application\/json(\s*;|$)/i;
    if (!accepted.test(contentType)) {
      return jsonError(
        c,
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        part ? "Parts require application/octet-stream"
          : multipart ? "Uploads require multipart/form-data"
          : "State-changing requests must send application/json",
      );
    }
    if (c.req.header("origin") !== publicOrigin) {
      return jsonError(c, 403, "CSRF_ORIGIN_MISMATCH", "Origin does not match this site");
    }
    // 浏览器带了才检查：Safari 16.4 之前不发这个头，上面的 Origin 校验已经够用。
    const fetchSite = c.req.header("sec-fetch-site");
    if (fetchSite && fetchSite !== "same-origin") {
      return jsonError(c, 403, "CSRF_CROSS_SITE", "Cross-site request rejected");
    }
    await next();
  };
}

import { createAdaptorServer, getRequestListener, RequestError } from "@hono/node-server";
import { createServer } from "node:http";

import { mediaDenial } from "./storage/files";

type ServerOptions = Parameters<typeof createAdaptorServer>[0];

export function createPublicServer(fetch: ServerOptions["fetch"], websocket?: ServerOptions["websocket"]) {
  const options = { overrideGlobalObjects: false };
  const handle = getRequestListener(fetch, options);
  // Node 适配器在进入 Hono 前就拒绝编码的点路径。媒体地址仍统一返回不可缓存的 404，
  // 不改写请求目标，也不重试路由。其他地址保留适配器原生的 400。
  const handleMedia = getRequestListener(fetch, {
    ...options,
    errorHandler(error) {
      if (error instanceof RequestError) return mediaDenial();
      const timeout = error instanceof Error && (error.name === "TimeoutError" || error.constructor.name === "TimeoutError");
      return new Response(null, { status: timeout ? 504 : 500 });
    },
  });
  const server = createServer((req, res) => {
    const listener = req.url?.startsWith("/media/") ? handleMedia : handle;
    return listener(req, res);
  });
  // 在同一个 HTTP 服务器上注册 Hono 的 WebSocket 升级处理器。
  createAdaptorServer({ ...options, fetch, websocket, createServer: () => server });
  return server;
}

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";

import { expectOk } from "@/shared/api-client";

import { createApp } from "./app";
import { createInProcessApi } from "./in-process-api";
import { testAppDeps } from "./testing/app-deps";

const ORIGIN = "https://community.test";
const META = { origin: ORIGIN, requestId: "req-1", clientIp: "203.0.113.7" };
const ignoreCookie = () => undefined;

describe("createInProcessApi", () => {
  test("在进程内调用自己的 /api/v1，不走网络", async () => {
    const app = createApp(testAppDeps().deps);
    const api = createInProcessApi(app, new Request(`${ORIGIN}/`), META, ignoreCookie);

    const meta = await (await expectOk(await api.api.v1.meta.$get())).json();

    expect(meta).toEqual({ name: "astrodx-community", apiVersion: 1 });
  });

  // 带上 Cookie，接口才认得出是同一个登录用户；沿用请求 ID，两条日志才串得起来；
  // 带上访客 IP，限流才算到这个人头上。
  test("沿用本次请求的 ID 和访客 IP，转发 Cookie，不转发别的头", async () => {
    const echo = new Hono().get("/api/v1/meta", (c) =>
      c.json({
        cookie: c.req.header("cookie") ?? null,
        requestId: c.req.header("x-request-id") ?? null,
        ip: c.req.header("cf-connecting-ip") ?? null,
        other: c.req.header("x-custom") ?? null,
      })
    );
    // 访客自己带来的 X-Request-Id 要被换成本次请求真正用的那个。
    const incoming = new Request(`${ORIGIN}/`, {
      headers: { cookie: "session=abc", "x-request-id": "from-visitor", "x-custom": "no" },
    });
    const api = createInProcessApi(echo, incoming, META, ignoreCookie);

    const body = (await (await api.api.v1.meta.$get()).json()) as unknown;

    expect(body).toEqual({ cookie: "session=abc", requestId: "req-1", ip: "203.0.113.7", other: null });
  });

  test("等待正常响应头并在返回前转发续期 Cookie，不等待流内容", async () => {
    const controller = new AbortController();
    let headers!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { headers = resolve; });
    const received: string[] = [];
    const api = createInProcessApi({ request: () => pending }, new Request(`${ORIGIN}/`), META, cookie => received.push(cookie));
    let returned = false;
    const response = api.api.v1.meta.$get({}, { init: { signal: controller.signal } }).then(value => {
      returned = true;
      expect(received).toEqual(["session=renewed; Path=/"]);
      return value;
    });
    await Bun.sleep(0);
    expect(returned).toBe(false);
    const body = new ReadableStream<Uint8Array>();
    headers(new Response(body, { headers: { "Set-Cookie": "session=renewed; Path=/" } }));
    const result = await response;
    expect(result.body).not.toBeNull();
    controller.abort();
    await result.body?.cancel();
  });

  test("已取消的请求不再调用 app.request", async () => {
    const controller = new AbortController();
    const reason = new DOMException("Cancelled before headers", "AbortError");
    controller.abort(reason);
    let dispatched = false;
    const api = createInProcessApi({ request: () => {
      dispatched = true;
      return Response.json({});
    } }, new Request(`${ORIGIN}/`), META, ignoreCookie);
    await expect(api.api.v1.meta.$get({}, { init: { signal: controller.signal } })).rejects.toBe(reason);
    expect(dispatched).toBe(false);
  });

  test("app.request 忽略 signal 时仍及时结束响应头等待", async () => {
    const controller = new AbortController();
    let headers!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { headers = resolve; });
    const api = createInProcessApi({ request: () => pending }, new Request(`${ORIGIN}/`), META, ignoreCookie);
    const outcome = api.api.v1.meta.$get({}, { init: { signal: controller.signal } }).then(
      () => "unexpected response",
      error => error
    );
    const reason = new DOMException("Discovery timed out", "TimeoutError");
    controller.abort(reason);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      expect(await Promise.race([
        outcome,
        new Promise<string>(resolve => { timer = setTimeout(() => resolve("still waiting for headers"), 100); }),
      ])).toBe(reason);
    } finally {
      clearTimeout(timer);
      headers(new Response(null));
      await outcome;
    }
  });

  test("取消后晚到的响应不转发 Cookie，并取消未读取的 body", async () => {
    const controller = new AbortController();
    let headers!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { headers = resolve; });
    const received: string[] = [];
    let cancelled = false;
    const api = createInProcessApi({ request: () => pending }, new Request(`${ORIGIN}/`), META, cookie => received.push(cookie));
    const response = api.api.v1.meta.$get({}, { init: { signal: controller.signal } }).catch(() => undefined);
    controller.abort();
    await Bun.sleep(0);
    headers(new Response(new ReadableStream({ cancel() { cancelled = true; } }), {
      headers: { "Set-Cookie": "session=too-late; Path=/" },
    }));
    await response;
    await Bun.sleep(0);
    expect(received).toEqual([]);
    expect(cancelled).toBe(true);
  });

  // 会话续期发生在进程内的请求里：新的会话 Cookie 只在那次请求的响应上，要交出去，由页面响应带回浏览器。
  test("接口响应里的每条 Set-Cookie 都交给 onSetCookie", async () => {
    const stub = new Hono().get("/api/v1/meta", (c) => {
      c.header("set-cookie", "adxc.session_token=renewed; Max-Age=2592000; Path=/", { append: true });
      c.header("set-cookie", "other=1; Path=/", { append: true });
      return c.json({ name: "astrodx-community", apiVersion: 1 });
    });
    const received: string[] = [];
    const api = createInProcessApi(stub, new Request(`${ORIGIN}/`), META, (cookie) => received.push(cookie));

    const res = await api.api.v1.meta.$get();

    expect(res.status).toBe(200);
    expect(received).toEqual(["adxc.session_token=renewed; Max-Age=2592000; Path=/", "other=1; Path=/"]);
  });
});

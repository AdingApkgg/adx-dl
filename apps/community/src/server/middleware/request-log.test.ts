import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { requestId } from "hono/request-id";

import { createLogger } from "@/shared/log";

import type { AppEnv } from "../app-env";
import { clientIp } from "./client-ip";
import { IN_PROCESS_ENV } from "../in-process-api";
import { requestLog } from "./request-log";

describe("requestLog", () => {
  test("记录方法、路径、状态码、耗时和请求 ID，不记查询串", async () => {
    const lines: string[] = [];
    const app = new Hono<AppEnv>()
      .use("*", requestId())
      .use("*", clientIp())
      .use("*", requestLog(createLogger((line) => lines.push(line))))
      .get("/healthz", (c) => c.text("ok"));

    const res = await app.request("/healthz?token=super-secret", {
      headers: { "cf-connecting-ip": "203.0.113.7" },
    });

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "{}");
    expect(entry).toMatchObject({
      event: "request",
      method: "GET",
      path: "/healthz",
      status: 200,
      ip: "203.0.113.7",
      requestId: res.headers.get("x-request-id"),
    });
    expect(typeof entry.ms).toBe("number");
    expect(lines[0]).not.toContain("super-secret");
  });
});

test("adds origin timing to public JSON and route data without changing existing metrics", async () => {
  const app = new Hono<AppEnv>().use(requestLog(createLogger(() => {})))
    .get("/page.data", c => c.body("route data", 200, { "Content-Type": "text/x-script", "Server-Timing": "db;dur=2" }))
    .get("/api/v1/test", c => c.json({ ok: true }));
  expect((await app.request("/page.data")).headers.get("Server-Timing")).toMatch(/^db;dur=2, app;dur=\d+\.\d$/);
  expect((await app.request("/api/v1/test")).headers.get("Server-Timing")).toMatch(/^app;dur=\d+\.\d$/);
  expect((await app.request("/api/v1/test", undefined, IN_PROCESS_ENV)).headers.get("Server-Timing")).toBeNull();
});

test("profile location capture requests omit the raw address from application access logs", async () => {
  const lines: string[] = [];
  const app = new Hono<AppEnv>()
    .use("*", requestId())
    .use("*", clientIp())
    .use("*", requestLog(createLogger(line => lines.push(line))))
    .post("/api/v1/me/profile/observation", c => c.body(null, 204))
    .post("/api/v1/me/profile/location/ip", c => c.body(null, 204));
  for (const path of ["/api/v1/me/profile/observation", "/api/v1/me/profile/location/ip"]) {
    await app.request(path, { method: "POST", headers: { "cf-connecting-ip": "203.0.113.7" } });
  }
  expect(lines).toHaveLength(2);
  for (const line of lines) expect(JSON.parse(line)).not.toHaveProperty("ip");
});

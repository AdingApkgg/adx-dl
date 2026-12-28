import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../acceptance/production-smoke.mjs", import.meta.url), "utf8");
const origin = "https://adxc.saop.cc";
const heartbeat = "/api/v1/presence/heartbeat";
const observation = "/api/v1/me/profile/observation";

// SSH ships one file. Run its actual interception, report and final gate without
// booting the production browser or reading the operator's environment.
function section(begin: string, end: string) {
  const from = source.indexOf(begin);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, "production smoke section missing");
  return source.slice(from, to);
}

type Route = (route: object) => Promise<string>;
const createSmoke = new Function("assert", "origin", `
  const env = {}, output = "", join = () => "";
  let report;
  const writeFile = (_, json) => { report = JSON.parse(json); };
  ${section("const steps =", "try {\n  const previewChart")}
  ${section("async function context(", "// Validate an explicitly supplied session")}
  return {
    async handler(auth) {
      let handler;
      browser = { newContext: async () => ({
        setDefaultTimeout() {}, setDefaultNavigationTimeout() {}, routeWebSocket() {}, on() {},
        route(_, fn) { handler = fn; },
      }) };
      await context(auth === "state" ? {} : undefined, auth === "bridge");
      return handler;
    },
    check() { ${section("assert.equal(routeFailures,", "await result('passed')")} },
    async report() { await result("failed"); return report; },
  };
`) as (assertion: typeof assert, base: string) => {
  handler(auth: "guest" | "state" | "bridge"): Promise<Route>;
  check(): void;
  report(): Promise<Record<string, unknown>>;
};

type Options = { method?: string; body?: string; type?: string; mime?: string; actor?: string };
function send(route: Route, path: string, opts: Options = {}) {
  return route({
    request: () => ({
      url: () => new URL(path, origin).href, method: () => opts.method ?? "POST",
      resourceType: () => opts.type ?? "fetch", postData: () => opts.body ?? "{}",
      headers: () => ({ "content-type": opts.mime ?? "application/json", "x-astrodx-actor": opts.actor }),
    }),
    abort: async (reason: string) => reason,
    continue: async () => "continued",
    fetch: async () => "fetched",
  });
}

test("background requests stay blocked across contexts without failing the read-only gate", async () => {
  const smoke = createSmoke(assert, origin);
  const authenticated = await smoke.handler("bridge");
  const guest = await smoke.handler("guest");
  expect(await send(authenticated, observation, { actor: "test-actor" })).toBe("blockedbyclient");
  expect(await send(authenticated, heartbeat)).toBe("blockedbyclient");
  expect(await send(guest, heartbeat)).toBe("blockedbyclient");
  expect(() => smoke.check()).not.toThrow();
  expect(await smoke.report()).toMatchObject({
    blockedBusinessWrites: 0, businessWrites: false,
    blockedBackgroundRequests: { profileObservation: 1, presenceHeartbeat: 2 },
  });
});

test("neither an explicit profile update nor a near match can use a background exception", async () => {
  const smoke = createSmoke(assert, origin);
  const state = await smoke.handler("state");
  const actor = "private-test-actor";
  expect(await send(state, observation, { actor })).toBe("blockedbyclient");
  const attempted: [string, Options][] = [
    [observation, { actor, body: '{"gpsCountryCode":"JP"}' }],
    [observation, {}],
    [heartbeat, { method: "PATCH" }],
    [heartbeat, { mime: "text/plain" }],
    [heartbeat, { type: "xhr" }],
    [heartbeat, { body: '{"test":true}' }],
    [heartbeat + "?key=private-query", {}],
    [heartbeat + "/other", {}],
  ];
  for (const [path, options] of attempted) expect(await send(state, path, options)).toBe("blockedbyclient");
  expect(await send(await smoke.handler("guest"), observation, { actor })).toBe("blockedbyclient");
  expect(() => smoke.check()).toThrow("UNEXPECTED_BUSINESS_WRITE_ATTEMPT");
  const proof = await smoke.report();
  expect(proof).toMatchObject({
    blockedBusinessWrites: 9, blockedBackgroundRequests: { profileObservation: 1, presenceHeartbeat: 0 },
  });
  expect(JSON.stringify(proof)).not.toMatch(/private-test-actor|private-query|gpsCountryCode/);
});

test("publication, account changes and unknown writes still abort and fail the gate", async () => {
  const smoke = createSmoke(assert, origin);
  const route = await smoke.handler("bridge");
  for (const path of ["/api/v1/me/charts/publish/prepare", "/api/v1/me/charts/publish/complete", "/api/v1/unknown"]) {
    expect(await send(route, path)).toBe("blockedbyclient");
  }
  expect(await send(route, "/api/v1/me/profile", { method: "PATCH" })).toBe("blockedbyclient");
  expect(await send(route, "/api/v1/me/sessions/1", { method: "DELETE" })).toBe("blockedbyclient");
  expect(() => smoke.check()).toThrow("UNEXPECTED_BUSINESS_WRITE_ATTEMPT");
  expect(await smoke.report()).toMatchObject({ blockedBusinessWrites: 5, businessWrites: false });
});

test("an upload PUT or a lookalike URL on another host cannot go unreported", async () => {
  const smoke = createSmoke(assert, origin);
  const route = await smoke.handler("bridge");
  expect(await send(route, "https://storage.test/adxc-files/chart-staging/file?private-signature", { method: "PUT" })).toBe("blockedbyclient");
  expect(await send(route, "https://other.test" + heartbeat)).toBe("blockedbyclient");
  expect(await send(route, "https://other.test/read", { method: "GET" })).toBe("blockedbyclient");
  expect(() => smoke.check()).toThrow("UNEXPECTED_BUSINESS_WRITE_ATTEMPT");
  const proof = await smoke.report();
  expect(proof).toMatchObject({
    blockedBusinessWrites: 2, blockedBackgroundRequests: { profileObservation: 0, presenceHeartbeat: 0 },
  });
  expect(JSON.stringify(proof)).not.toContain("private-signature");
});

test("only the existing anonymous download manifest fixture may pass through", async () => {
  const smoke = createSmoke(assert, origin);
  const path = "/api/v1/download-plans";
  const fixture = { body: '{"publicIds":["1"]}' };
  const guest = await smoke.handler("guest");
  expect(await send(guest, path, fixture)).toBe("continued");
  expect(await send(guest, "/api/v1/me", { method: "GET" })).toBe("continued");
  expect(() => smoke.check()).not.toThrow();
  expect(await send(guest, path, { body: '{"publicIds":["2"]}' })).toBe("blockedbyclient");
  expect(await send(await smoke.handler("bridge"), path, fixture)).toBe("blockedbyclient");
  expect(() => smoke.check()).toThrow("UNEXPECTED_BUSINESS_WRITE_ATTEMPT");
  expect(await smoke.report()).toMatchObject({ blockedBusinessWrites: 2 });
});

import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../acceptance/production-smoke.mjs", import.meta.url), "utf8");
const origin = "https://adxc.saop.cc";
const heartbeat = "/api/v1/presence/heartbeat";
const observation = "/api/v1/me/profile/observation";
const activity = "/api/v1/stats/activity";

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
    enter(name, preview) { phase = name; previewCoverage = preview ? { chart: preview } : null; },
    verifyPreviewAudio,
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
  enter(name: string, preview?: string): void;
  verifyPreviewAudio(page: object, path: string, expectedOrigin: string, open: () => Promise<void>): Promise<void>;
  handler(auth: "guest" | "state" | "bridge"): Promise<Route>;
  check(): void;
  report(): Promise<Record<string, unknown>>;
};

type Options = {
  method?: string; body?: string; type?: string; mime?: string; actor?: string;
  cookie?: string; authorization?: string;
};
function send(route: Route, path: string, opts: Options = {}) {
  return route({
    request: () => ({
      url: () => new URL(path, origin).href, method: () => opts.method ?? "POST",
      resourceType: () => opts.type ?? "fetch", postData: () => opts.body ?? "{}",
      headers: () => ({ "content-type": opts.mime ?? "application/json", "x-astrodx-actor": opts.actor }),
      allHeaders: async () => ({ cookie: opts.cookie, authorization: opts.authorization }),
    }),
    abort: async (reason: string) => reason,
    continue: async (options?: { headers?: object }) => options?.headers ? "replaced-headers" : "continued",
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

test("opening the fixture and saving both formats blocks counters without failing the read-only gate", async () => {
  const smoke = createSmoke(assert, origin);
  const guest = await smoke.handler("guest");
  const account = await smoke.handler("bridge");
  smoke.enter("catalog_chart_comments_and_download_link");
  const view = { body: '{"metric":"views","publicIds":["1"]}' };
  const download = { body: '{"metric":"downloads","publicIds":["1"]}' };
  expect(await send(guest, activity, view)).toBe("blockedbyclient");
  expect(await send(guest, activity, download)).toBe("blockedbyclient");
  expect(await send(guest, activity, download)).toBe("blockedbyclient");
  smoke.enter("signed_in_notifications_forum_and_comment_composers");
  expect(await send(account, activity, view)).toBe("blockedbyclient");
  smoke.enter("production_required_chart_preview", "42");
  expect(await send(guest, activity, { body: '{"metric":"views","publicIds":["42"]}' })).toBe("blockedbyclient");
  expect(() => smoke.check()).not.toThrow();
  expect(await smoke.report()).toMatchObject({
    blockedBusinessWrites: 0, businessWrites: false,
    blockedBackgroundRequests: { chartViews: 3, chartDownloads: 2 },
  });
});

test("unrelated counters, likes, uploads and lookalike requests still fail the gate", async () => {
  const smoke = createSmoke(assert, origin);
  const guest = await smoke.handler("guest");
  const body = '{"metric":"views","publicIds":["1"]}';
  const download = { body: '{"metric":"downloads","publicIds":["1"]}' };
  expect(await send(guest, activity, download)).toBe("blockedbyclient");
  smoke.enter("catalog_chart_comments_and_download_link");
  expect(await send(await smoke.handler("bridge"), activity, download)).toBe("blockedbyclient");
  const attempts: [string, Options][] = [
    [activity, { body: '{"metric":"views","publicIds":["42"]}' }],
    [activity, { body: '{"metric":"downloads","publicIds":["1","2"]}' }],
    [activity, { body: '{"metric":"views","publicIds":["1"],"extra":true}' }],
    [activity, { body: '{"metric":"likes","publicIds":["1"]}' }],
    [activity, { body, method: "PUT" }],
    [activity, { body, type: "xhr" }],
    [activity, { body, mime: "text/plain" }],
    [activity + "?ref=test", { body }],
    ["https://other.test" + activity, { body }],
    ["/api/v1/stats/play", { body }],
    ["/api/v1/stats/charts/1/like", { method: "PUT", body: '{"liked":true}' }],
    ["/api/v1/me/charts/publish/complete", { body }],
  ];
  for (const [path, options] of attempts) expect(await send(guest, path, options)).toBe("blockedbyclient");
  expect(() => smoke.check()).toThrow("UNEXPECTED_BUSINESS_WRITE_ATTEMPT");
  const proof = await smoke.report();
  expect(proof).toMatchObject({
    blockedBusinessWrites: 14, blockedBackgroundRequests: { chartViews: 0, chartDownloads: 0 },
  });
  expect(JSON.stringify(proof)).not.toMatch(/publicIds|ref=test|liked/);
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

test("the signed-in bridge lets Chromium handle public preview redirects without overriding Origin", async () => {
  const smoke = createSmoke(assert, origin);
  const route = await smoke.handler("bridge");
  for (const role of ["audio", "maidata", "cover"]) {
    const url = "/api/v1/charts/1/versions/12345678-1234-4321-8321-123456789abc/assets/" + role;
    expect(await send(route, url, { method: "GET" })).toBe("continued");
  }
  expect(() => smoke.check()).not.toThrow();
});

test("credential-bearing public media requests never leave a bridge browser", async () => {
  const smoke = createSmoke(assert, origin);
  const route = await smoke.handler("bridge");
  const url = "/api/v1/charts/1/versions/12345678-1234-4321-8321-123456789abc/assets/audio";
  expect(await send(route, url, { method: "GET", cookie: "private-cookie" })).toBe("failed");
  expect(await send(route, url, { method: "GET", authorization: "private-auth" })).toBe("failed");
  expect(() => smoke.check()).toThrow("BROWSER_REQUEST_FAILURES");
  const proof = await smoke.report();
  expect(proof).toMatchObject({ routeFailures: 2 });
  expect(JSON.stringify(proof)).not.toMatch(/private-cookie|private-auth/);
});

// The browser follows the redirect even when the intercepted Playwright
// response still points to the initial application URL.
async function previewTransfer(overrides: { host?: string; bytes?: number; status?: number; failed?: boolean } = {}) {
  const smoke = createSmoke(assert, origin);
  const path = "/api/v1/charts/1/versions/fixture/assets/audio";
  const url = origin + path;
  const target = (overrides.host ?? "https://adxc-s3.saop.cc") + "/public.mp3";
  const cdp = Object.assign(new EventEmitter(), { send: async () => {}, detach: async () => {} });
  const page = { context: () => ({ newCDPSession: async () => cdp }) };
  await smoke.verifyPreviewAudio(page, path, "https://adxc-s3.saop.cc", async () => {
    const requestId = "audio";
    cdp.emit("Network.requestWillBeSent", { requestId, request: { url, method: "GET" } });
    cdp.emit("Network.requestWillBeSent", { requestId, request: { url: target, method: "GET" }, redirectResponse: { status: 307 } });
    cdp.emit("Network.responseReceived", { requestId, response: { status: overrides.status ?? 200, url: target } });
    cdp.emit("Network.dataReceived", { requestId: "unrelated", dataLength: 180 });
    cdp.emit("Network.loadingFinished", { requestId: "unrelated" });
    cdp.emit("Network.dataReceived", { requestId, dataLength: overrides.bytes ?? 24 });
    cdp.emit(overrides.failed ? "Network.loadingFailed" : "Network.loadingFinished", { requestId });
  });
}

test("preview validates the final browser response for that audio request", async () => {
  await previewTransfer();
  await expect(previewTransfer({ host: origin })).rejects.toThrow("REOPEN_AUDIO_ORIGIN");
  await expect(previewTransfer({ status: 404 })).rejects.toThrow("REOPEN_AUDIO_STATUS");
  await expect(previewTransfer({ bytes: 0 })).rejects.toThrow("REOPEN_AUDIO_BODY_REQUIRED");
  await expect(previewTransfer({ failed: true })).rejects.toThrow("REOPEN_AUDIO_LOAD_FAILED");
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

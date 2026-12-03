import { lstat } from "node:fs/promises";
import { isIP } from "node:net";

type Account = { id: string; publicId: string; cookie: string };
const requestTimeout = 15_000;
const livePath = "/api/v1/me/chat/live";
const apiPath = "/api/v1/me/chat";
const sockets = new Set<WebSocket>();

class ProbeFailure extends Error {}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ProbeFailure(message);
}

function parseJson(value: string, label: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new ProbeFailure(`${label} did not return JSON`);
  }
}

function record(value: unknown, label: string): Record<string, unknown> {
  check(typeof value === "object" && value !== null && !Array.isArray(value), `${label} has an unexpected shape`);
  return value as Record<string, unknown>;
}

function readAccount(value: unknown): Account {
  const { id, publicId, cookie } = record(value, "Account fixture");
  check(typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id), "Invalid fixture account ID");
  check(typeof publicId === "string" && /^[1-9][0-9]{0,18}$/.test(publicId), "Invalid fixture public ID");
  check(typeof cookie === "string" && /^__Secure-adxc\.session_token=[a-zA-Z0-9_.+%=/-]{1,1024}$/.test(cookie), "Invalid preview session cookie shape");
  return { id, publicId, cookie };
}

async function loadAccounts() {
  const file = process.env.ASTRODX_PREVIEW_ACCOUNTS_FILE;
  check(file, "ASTRODX_PREVIEW_ACCOUNTS_FILE is required");
  const stat = await lstat(file);
  check(stat.isFile() && !(stat.mode & 0o077) && stat.size <= 4096, "Account fixtures require a private regular file of at most 4 KiB");
  const raw = record(parseJson(await Bun.file(file).text(), "Account fixture"), "Account fixture");
  const a = readAccount(raw.a), b = readAccount(raw.b);
  check(a.id !== b.id && a.publicId !== b.publicId && a.cookie !== b.cookie, "Preview requires two distinct accounts");
  return { a, b };
}

function config() {
  const origin = process.env.ASTRODX_PREVIEW_ORIGIN;
  check(origin, "ASTRODX_PREVIEW_ORIGIN is required");
  const url = URL.parse(origin);
  check(url && url.protocol === "https:" && url.origin === origin && !isIP(url.hostname) && url.hostname.includes(".") &&
    url.hostname !== "adxc.saop.cc" && !url.hostname.endsWith(".localhost") && !url.hostname.endsWith(".test"), "Use the canonical HTTPS origin of the dedicated public preview");
  const traceOrigin = process.env.ASTRODX_PREVIEW_TRACE_ORIGIN ?? origin;
  check(traceOrigin === origin || traceOrigin === "https://adxc.saop.cc", "Use the preview origin or its existing owned Cloudflare trace endpoint");
  const markerPath = process.env.ASTRODX_PREVIEW_REVISION_PATH;
  const expectedRevision = process.env.ASTRODX_PREVIEW_REVISION;
  const allowed = process.env.ASTRODX_PREVIEW_EGRESS_COUNTRIES?.split(",").map(value => value.trim());
  const proxy = process.env.ASTRODX_PREVIEW_PROXY;
  check(proxy || !Object.keys(process.env).some(k => /^(?:all|http|https|ws|wss)_proxy$/i.test(k) && process.env[k]),
    "Configure the same explicit proxy for HTTPS and WSS, or use a verified direct environment");
  check(!proxy || traceOrigin === origin, "A proxied measurement must use the exact preview origin");
  check(!allowed?.some(code => !/^[A-Z]{2}$/.test(code) || code === "CN"), "Expected overseas egress country codes must be uppercase and exclude CN");
  if (markerPath) {
    const marker = URL.parse(markerPath, origin);
    check(/^\/[a-zA-Z0-9._/-]+$/.test(markerPath) && marker?.origin === origin && marker.pathname === markerPath,
      "Invalid preview revision path");
    check(expectedRevision && /^[a-f0-9]{40}$/.test(expectedRevision), "Expected preview revision must be a full lowercase SHA");
  }
  return { origin, traceOrigin, markerPath, expectedRevision, proxy, allowed };
}

function socketEvent(socket: WebSocket, type: "open" | "close" | "change", label: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const wanted = type === "change" ? "message" : type;
    const timer = setTimeout(() => fail("timed out"), requestTimeout);
    function cleanup() {
      clearTimeout(timer);
      socket.removeEventListener(wanted, completed);
      socket.removeEventListener("error", errored);
      if (type !== "close") socket.removeEventListener("close", closed);
    }
    function fail(reason: string) {
      cleanup();
      reject(new ProbeFailure(`${label} ${reason}`));
    }
    function errored() { fail("reported a transport error"); }
    function closed() { fail("closed before the expected event"); }
    function completed(event: Event) {
      if (type === "change") {
        const payload = (event as MessageEvent).data;
        if (typeof payload !== "string" || payload.length > 64) return fail("returned an unexpected frame");
        let obj: Record<string, unknown>;
        try {
          obj = record(parseJson(payload, "WSS frame"), "WSS frame");
        } catch { return fail("returned an invalid frame"); }
        if (obj.type === "heartbeat" && Object.keys(obj).length === 1) return;
        if (obj.type !== "changed" || Object.keys(obj).length !== 1) return fail("returned an unexpected frame");
      }
      cleanup();
      resolve();
    }
    socket.addEventListener(wanted, completed);
    socket.addEventListener("error", errored);
    if (type !== "close") socket.addEventListener("close", closed);
  });
}

async function main() {
  const { origin, traceOrigin, markerPath, expectedRevision, proxy, allowed } = config();
  async function fetchStage(path: string, init?: RequestInit) {
    const url = new URL(path, origin);
    check(url.origin === origin, "Refusing to send a request outside the preview origin");
    try {
      const request = { ...init, redirect: "error", signal: AbortSignal.timeout(requestTimeout), proxy } as const;
      return await fetch(url, request);
    } catch {
      throw new ProbeFailure("HTTPS request failed or redirected");
    }
  }

  // Pin TLS, and measure location on the candidate's own Cloudflare entry in the same process as WSS.
  const trace = await fetch(new URL("/cdn-cgi/trace", traceOrigin), {
    headers: { "cache-control": "no-store" },
    redirect: "error",
    signal: AbortSignal.timeout(requestTimeout),
    proxy,
  }).catch(() => { throw new ProbeFailure("HTTPS egress trace failed or redirected"); });
  check(trace.ok, `Preview egress trace returned HTTP ${trace.status}`);
  const fields = new Map((await trace.text()).trim().split("\n").map(line => {
    const split = line.indexOf("=");
    return [line.slice(0, split), line.slice(split + 1)];
  }));
  const country = fields.get("loc"), colo = fields.get("colo");
  check(fields.get("h") === new URL(traceOrigin).hostname && /^TLSv1\.[23]$/.test(fields.get("tls") ?? ""), "Egress trace was not served by the preview TLS origin");
  check(country && /^[A-Z]{2}$/.test(country) && !["CN", "XX", "T1"].includes(country) && (!allowed || allowed.includes(country)) &&
    colo && /^[A-Z0-9]{3}$/.test(colo), "Preview request has no verified overseas egress from the expected geography");

  const ready = await fetchStage("/healthz");
  check(ready.ok, `Preview health returned HTTP ${ready.status}`);
  check(record(parseJson(await ready.text(), "Preview health"), "Preview health").ok === true, "Preview health did not confirm readiness");
  let revision: string | undefined;
  if (markerPath) {
    const marker = await fetchStage(markerPath, { headers: { "cache-control": "no-store" } });
    check(marker.ok && (await marker.text()).trim() === expectedRevision, "Preview revision marker did not match the expected commit");
    revision = expectedRevision;
  }

  const { a, b } = await loadAccounts();
  async function chat(account: Account, path: string, operation: string, status: number, method = "GET", body?: unknown) {
    const headers = new Headers({ cookie: account.cookie, "x-astrodx-actor": account.id, origin });
    if (method !== "GET") headers.set("content-type", "application/json");
    const response = await fetchStage(`${apiPath}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    check(response.status === status, `${operation} returned HTTP ${response.status}, expected ${status}`);
    check(response.headers.get("cache-control")?.toLowerCase().includes("no-store"), `${operation} did not set Cache-Control: no-store`);
    if (status !== 204) return record(parseJson(await response.text(), operation), operation);
  }

  const durations: Record<string, number> = {};
  async function connect(account: Account, label: string) {
    const began = performance.now();
    const url = new URL(livePath, origin);
    url.protocol = "wss:";
    const socket = new WebSocket(url, { headers: { cookie: account.cookie, origin }, proxy });
    sockets.add(socket);
    socket.addEventListener("close", () => sockets.delete(socket), { once: true });
    await socketEvent(socket, "open", label);
    durations[label] = Math.round(performance.now() - began);
    return socket;
  }

  async function withChange<T>(clients: WebSocket[], label: string, mutation: () => Promise<T>) {
    const began = performance.now();
    const changes = clients.map(socket => socketEvent(socket, "change", label));
    const [result] = await Promise.all([mutation(), ...changes]);
    durations[label] = Math.round(performance.now() - began);
    return result;
  }

  async function received(by: Account, path: string, label: string, sequence: number, text: string) {
    const page = await chat(by, `${path}?after=${sequence - 1}`, label, 200);
    check(page && page.hasMore === false && Array.isArray(page.messages) && page.messages.length === 1, `${label} did not return exactly one new message`);
    const message = record(page.messages[0], label);
    check(message.sequence === sequence && message.text === text && message.authoredByMe === false && message.clientId === null,
      `${label} did not return the expected peer message`);
  }

  for (const fixture of [a, b]) {
    const inbox = await chat(fixture, "", "Preview fixture inbox", 200);
    check(inbox && Array.isArray(inbox.threads) && inbox.threads.length === 0, "Preview fixture accounts must have empty inboxes");
  }
  await chat(b, "/preferences", "Recipient opt-in", 204, "PUT", { enabled: true });
  const clients = await Promise.all([connect(a, "initial_a_wss"), connect(b, "initial_b_wss")]);
  const [socketA, socketB] = clients;
  const request = await withChange(clients, "consent_request", () => chat(a, "/requests", "Consent request", 201, "POST", {
    recipientPublicId: b.publicId,
    text: "International preview consent test",
  }));
  const thread = record(request?.thread, "Created conversation");
  check(typeof thread.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(thread.id), "Created conversation has an invalid ID");
  const threadPath = `/threads/${thread.id}`, messages = `${threadPath}/messages`;
  await withChange(clients, "consent_accept", () => chat(b, `${threadPath}/accept`, "Consent accept", 204, "POST"));

  function send(from: Account, text: string, label: string) {
    return chat(from, messages, label, 201, "POST", { clientId: crypto.randomUUID(), text });
  }
  const nonce = crypto.randomUUID();
  const textA = `海外送信 ${nonce}`, textB = `收到并回复 ${nonce}`, textOffline = `Message while disconnected ${nonce}`, textRejoined = `再接続後 ${nonce}`;
  await withChange(clients, "a_to_b_live", () => send(a, textA, "A to B"));
  await received(b, messages, "B received A's live message", 2, textA);
  await withChange(clients, "b_to_a_live", () => send(b, textB, "B to A"));
  await received(a, messages, "A received B's live message", 3, textB);

  const closed = socketEvent(socketB, "close", "Forced receiver disconnection");
  socketB.terminate();
  await closed;
  await withChange([socketA], "offline_message", () => send(a, textOffline, "Message during disconnection"));
  const rejoined = await connect(b, "reconnected_b_wss");
  await received(b, messages, "Receiver backfill after reconnect", 4, textOffline);
  await withChange([socketA, rejoined], "post_reconnect_live", () => send(a, textRejoined, "Message after reconnect"));
  await received(b, messages, "Receiver live delivery after reconnect", 5, textRejoined);

  console.log(JSON.stringify({ result: "passed", previewOrigin: origin, revision, egress: { country, colo, traceOrigin },
    authenticatedWss: true, bidirectionalLiveDelivery: true, forcedDisconnect: true, backfillAfterReconnect: true,
    postReconnectLiveDelivery: true, durationsMs: durations, completedAt: new Date().toISOString() }));
}

try {
  await main();
} catch (error) {
  // Do not print unknown errors, URLs, HTTP bodies, headers, input data, or stack traces.
  console.error(error instanceof ProbeFailure ? error.message : "Unexpected preview probe failure");
  process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.terminate();
}

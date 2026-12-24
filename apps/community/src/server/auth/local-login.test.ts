import { beforeAll, expect, spyOn, test } from "bun:test";
import { and, eq } from "drizzle-orm";

import { createApp } from "../app";
import { account, user, userPublicIds } from "../db/schema";
import { createMemoryRateLimitStore } from "../middleware/rate-limit";
import { testAppDeps } from "../testing/app-deps";
import { ageSessions, createTestAuth, currentUserId, signInWithQq } from "../testing/auth";
import { Browser } from "../testing/auth-browser";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";
import { testRedis } from "../testing/test-redis";
import { createRedisQqCodeStore } from "./qq/codes";
import { totpCode } from "./totp";

beforeAll(resetTestDatabase, 30_000);

function fixture() {
  const mail: { email: string; code: string }[] = [];
  const { auth, outbox, logs } = createTestAuth({
    emailLogin: {
      codes: createRedisQqCodeStore({
        redis: { send: async (command, args) => (await testRedis()).send(command, args) },
        limits: createMemoryRateLimitStore(),
        prefix: `test:${crypto.randomUUID()}:email:`,
        limitPrefix: "email",
      }),
      async send(email, code) { mail.push({ email, code }); },
    },
  });
  const app = createApp(testAppDeps({ auth }).deps);
  return { mail, outbox, logs, browser: (ip?: string) => new Browser(app, { ip }) };
}

async function sendEmail(browser: Browser, email: string, intent = "login") {
  return browser.request("POST", "/api/auth/email-login/send-code", { body: { email, intent, turnstileToken: "pass" } });
}

function checkEmail(browser: Browser, email: string, code: string, intent = "login") {
  return browser.request("POST", "/api/auth/email-login/verify", { body: { email, code, intent } });
}

function seedFromKey(key: string) {
  let buffer = 0, bits = 0;
  const result: number[] = [];
  for (const value of key) {
    buffer = (buffer << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(value);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      result.push((buffer >>> bits) & 255);
    }
  }
  return Buffer.from(result).toString("base64url");
}

test("TOTP uses the RFC 6238 SHA1 counter and preserves leading zeroes", () => {
  const seed = Buffer.from("12345678901234567890").toString("base64url");
  expect(totpCode(seed, 1)).toBe("287082");
  expect(totpCode(seed, Math.floor(1111111109 / 30))).toBe("081804");
});

test("email code creates a verified login identity without replacing the internal placeholder email", async () => {
  const { browser, mail, logs } = fixture();
  const client = browser(), address = "first@example.test";
  expect((await sendEmail(client, "First@Example.Test")).status).toBe(200);
  expect(mail[0]?.email).toBe(address);
  const otp = mail[0].code;
  expect(otp).toMatch(/^[0-9]{6}$/);
  expect((await checkEmail(browser(), address, otp)).status).toBe(401);
  const response = await checkEmail(client, address, otp);
  expect(response.status).toBe(200);
  expect(response.json.isNewUser).toBe(true);
  const userId = await currentUserId(client);
  const db = testDbHandle().db;
  const [member] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  expect(member.email).toBe(`${userId}@placeholder.invalid`);
  expect((await db.select({ id: account.accountId }).from(account).where(eq(account.userId, userId)))).toEqual([{ id: address }]);
  expect((await checkEmail(client, address, otp)).status).toBe(401);
  expect(JSON.stringify(logs())).not.toContain(address);
});

test("email binding requires a recent session and consumes only its own verification code", async () => {
  const { browser, mail, outbox } = fixture();
  const client = browser();
  const address = "linked@example.test";
  expect((await sendEmail(client, address, "link")).status).toBe(401);
  expect((await signInWithQq(client, outbox)).verified.status).toBe(200);
  const owner = await currentUserId(client);
  expect((await sendEmail(client, address, "link")).status).toBe(200);
  expect((await checkEmail(client, address, mail[0].code)).status).toBe(401);
  expect((await checkEmail(client, address, mail[0].code, "link")).status).toBe(200);
  const binding = await client.request("GET", "/api/v1/me/logins");
  expect(binding.json.accounts).toEqual(expect.arrayContaining([expect.objectContaining({ provider: "email-otp", email: address })]));
  await ageSessions(owner, 11);
  expect((await sendEmail(client, "another@example.test", "link")).json.code).toBe("REAUTH_REQUIRED");
});

test("TOTP confirms ownership, encrypts enrollment, rejects replays and supports unlinking", async () => {
  const { browser, outbox } = fixture();
  const owner = browser();
  const begin = () => owner.request("POST", "/api/auth/totp-login/begin-enrollment");
  expect((await begin()).status).toBe(401);
  expect((await signInWithQq(owner, outbox)).verified.status).toBe(200);
  const ownerId = await currentUserId(owner);
  const db = testDbHandle().db;
  const [identity] = await db.select({ publicId: userPublicIds.publicId }).from(userPublicIds).where(eq(userPublicIds.userId, ownerId));
  const publicId = String(identity.publicId);
  const started = await begin();
  expect(started.status).toBe(200);
  expect(started.headers.get("cache-control")).toBe("no-store");
  const enrollment = new URL(String(started.json.uri));
  expect(enrollment.pathname).toBe(`/iNote:${publicId}`);
  expect(enrollment.searchParams.get("issuer")).toBe("iNote");
  const key = String(started.json.setupKey);
  expect(key).toMatch(/^[A-Z2-7]{32}$/);
  const seed = seedFromKey(key);
  let now = Date.now();
  const clock = spyOn(Date, "now").mockImplementation(() => now);
  try {
    let nextCode = totpCode(seed, Math.floor(now / 30_000));
    const confirmed = await owner.request("POST", "/api/auth/totp-login/confirm-enrollment", { body: { code: nextCode } });
    expect(confirmed.status).toBe(200);
    const rows = await db.select({ id: account.id, password: account.password })
      .from(account).where(and(eq(account.providerId, "totp"), eq(account.userId, ownerId)));
    expect(rows).toHaveLength(1);
    expect(rows[0].password).not.toContain(key);
    expect(rows[0].password).not.toContain(seed);
    expect((await begin()).status).toBe(409);
    const signIn = (client: Browser, turnstileToken = "pass") => client.request("POST", "/api/auth/totp-login/verify", {
      body: { publicId, code: nextCode, turnstileToken },
    });
    expect((await signIn(browser())).status).toBe(401);
    now += 30_000;
    nextCode = totpCode(seed, Math.floor(now / 30_000));
    expect((await signIn(browser(), "wrong captcha")).status).toBe(403);
    const left = browser(), right = browser();
    const parallel = await Promise.all([signIn(left), signIn(right)]);
    expect(parallel.map(value => value.status).sort()).toEqual([200, 401]);
    expect(await currentUserId(parallel[0].status === 200 ? left : right)).toBe(ownerId);
    const listed = await owner.request("GET", "/api/v1/me/logins");
    expect(listed.json.accounts).toEqual(expect.arrayContaining([expect.objectContaining({ provider: "totp" })]));
    expect(listed.text).not.toContain(seed);
    const removed = await owner.request("POST", "/api/auth/unlink-account", { body: { accountId: rows[0].id } });
    expect(removed.status).toBe(200);
    now += 30_000;
    nextCode = totpCode(seed, Math.floor(now / 30_000));
    expect((await signIn(browser())).status).toBe(401);
  } finally {
    clock.mockRestore();
  }
});

test("TOTP checks the origin and limits the same account across IP addresses", async () => {
  const { browser, outbox } = fixture();
  const owner = browser();
  expect((await signInWithQq(owner, outbox)).verified.status).toBe(200);
  const crossSite = await owner.request("POST", "/api/auth/totp-login/begin-enrollment", { origin: "https://other.example.test" });
  expect(crossSite.status).toBe(403);
  expect(crossSite.json.setupKey).toBeUndefined();

  for (let i = 1; i <= 9; i++) {
    const result = await browser(`198.51.100.${i}`).request("POST", "/api/auth/totp-login/verify", {
      body: { publicId: "9007199254740993", code: "012345", turnstileToken: "pass" },
    });
    expect(result.status).toBe(i === 9 ? 429 : 401);
  }
});

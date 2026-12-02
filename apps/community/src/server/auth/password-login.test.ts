import { beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";

import { createApp } from "../app";
import { account } from "../db/schema";
import { testAppDeps } from "../testing/app-deps";
import { ageSessions, createTestAuth, currentUserId, signInWithQq } from "../testing/auth";
import { Browser } from "../testing/auth-browser";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";

beforeAll(resetTestDatabase, 30_000);

const firstPassword = "test password with trailing space ";
const newPassword = "different test password for rotation";

function fixture() {
  const { auth, outbox, logs } = createTestAuth();
  const app = createApp(testAppDeps({ auth }).deps);
  return { outbox, logs, browser: (ip?: string) => new Browser(app, { ip }) };
}

function bind(client: Browser, username: string, password = firstPassword) {
  return client.request("POST", "/api/auth/password-login/bind", { body: { username, password } });
}

function signIn(client: Browser, username: string, password = firstPassword, turnstileToken = "pass") {
  return client.request("POST", "/api/auth/password-login/sign-in", { body: { username, password, turnstileToken } });
}

function change(client: Browser, password = newPassword) {
  return client.request("POST", "/api/auth/password-login/change-password", { body: { password } });
}

test("only existing accounts can bind a unique case-insensitive username and sign in with it", async () => {
  const { browser, outbox, logs } = fixture();
  const owner = browser();
  expect((await bind(owner, "Mixed.Name")).status).toBe(401);
  expect((await signInWithQq(owner, outbox)).verified.status).toBe(200);
  const ownerId = await currentUserId(owner);
  expect((await bind(owner, "Mixed.Name")).status).toBe(200);
  expect((await bind(owner, "another_name")).status).toBe(409);

  const other = browser();
  expect((await signInWithQq(other, outbox)).verified.status).toBe(200);
  expect((await bind(other, "mixed.name")).status).toBe(409);

  const session = browser();
  const incorrect = await signIn(session, "mixed.name", firstPassword.trimEnd());
  const missing = await signIn(session, "missing.user");
  expect(incorrect.status).toBe(401);
  expect(missing.status).toBe(401);
  expect(incorrect.json).toEqual(missing.json);
  expect((await signIn(session, "mixed.name", firstPassword, "fail")).status).toBe(403);
  expect((await signIn(session, "MIXED.NAME")).status).toBe(200);
  expect(await currentUserId(session)).toBe(ownerId);

  const [credential] = await testDbHandle().db.select().from(account)
    .where(and(eq(account.userId, ownerId), eq(account.providerId, "password")));
  expect(credential?.accountId).toBe("mixed.name");
  expect(credential?.password).toBeTruthy();
  expect(credential?.password).not.toContain(firstPassword);
  const methods = await session.request("GET", "/api/v1/me/logins");
  expect(methods.json.accounts).toEqual(expect.arrayContaining([
    expect.objectContaining({ provider: "password", username: "mixed.name" }),
  ]));
  expect(methods.text).not.toContain(credential.password!);
  expect(JSON.stringify(logs())).not.toContain(firstPassword);
});

test("changing a password retains the current session and revokes other sessions", async () => {
  const { browser, outbox } = fixture();
  const owner = browser();
  expect((await signInWithQq(owner, outbox)).verified.status).toBe(200);
  expect((await bind(owner, "rotation_user")).status).toBe(200);
  const previous = browser();
  expect((await signIn(previous, "rotation_user")).status).toBe(200);
  expect((await change(owner)).status).toBe(200);
  expect((await owner.request("GET", "/api/v1/me")).status).toBe(200);
  expect((await previous.request("GET", "/api/v1/me")).status).toBe(401);
  expect((await signIn(browser(), "rotation_user")).status).toBe(401);
  expect((await signIn(browser(), "rotation_user", newPassword)).status).toBe(200);
  await ageSessions(await currentUserId(owner), 11);
  expect((await change(owner)).json.code).toBe("REAUTH_REQUIRED");
});

test("binding respects origin and recent authentication", async () => {
  const { browser, outbox } = fixture();
  const owner = browser();
  expect((await signInWithQq(owner, outbox)).verified.status).toBe(200);
  const foreign = await owner.request("POST", "/api/auth/password-login/bind", {
    origin: "https://other.example",
    body: { username: "origin_test", password: firstPassword },
  });
  expect(foreign.status).toBe(403);
  await ageSessions(await currentUserId(owner), 11);
  expect((await bind(owner, "origin_test")).json.code).toBe("REAUTH_REQUIRED");
});

test("concurrent bindings leave only one password login for the account", async () => {
  const { browser, outbox } = fixture();
  const owner = browser();
  expect((await signInWithQq(owner, outbox)).verified.status).toBe(200);
  const responses = await Promise.all([bind(owner, "concurrent_one"), bind(owner, "concurrent_two")]);
  expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
  const methods = await owner.request("GET", "/api/v1/me/logins");
  expect(methods.json.accounts.filter((item: { provider: string }) => item.provider === "password")).toHaveLength(1);
});

test("password attempts share a username limit across IPs and case variants", async () => {
  const { browser } = fixture();
  for (let attempt = 1; attempt <= 10; attempt++) {
    const client = browser(`203.0.113.${100 + attempt}`);
    const username = attempt % 2 ? "Missing_User" : "missing_user";
    expect((await signIn(client, username)).status).toBe(401);
  }
  expect((await signIn(browser("203.0.113.120"), "MISSING_USER")).status).toBe(429);
});

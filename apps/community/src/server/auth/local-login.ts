import { APIError, type BetterAuthPlugin, defineErrorCodes } from "better-auth";
import { createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { expireCookie, setSessionCookie } from "better-auth/cookies";
import { constantTimeEqual, generateRandomString, symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";

import type { Logger } from "@/shared/log";
import { TURNSTILE_ACTIONS, type TurnstileAction } from "@/shared/turnstile-actions";
import type { Db } from "../db/client";
import { account, session, user, userPublicIds } from "../db/schema";
import type { RateLimitStore } from "../middleware/rate-limit";
import { withTimeout } from "../with-timeout";
import { ACCOUNT_ERROR_CODES } from "./account-rules";
import type { QqCodeStore } from "./qq/codes";
import type { QqHasher } from "./qq/hasher";
import { isRecentLogin } from "./recent-login";
import { matchingTotpStep, newTotpKey } from "./totp";
import { type TurnstileVerifier, turnstileRemoteIp } from "./turnstile";

export const LOCAL_LOGIN_ERRORS = defineErrorCodes({
  LOCAL_LOGIN_UNAVAILABLE: "This sign-in method is unavailable",
  LOCAL_LOGIN_CAPTCHA_FAILED: "Captcha verification failed",
  LOCAL_LOGIN_RATE_LIMITED: "Too many attempts",
  LOCAL_LOGIN_CODE_INVALID: "Invalid or expired sign-in code",
  LOCAL_LOGIN_ENROLLMENT_EXPIRED: "Start enrollment again",
  LOCAL_LOGIN_ALREADY_LINKED: "This sign-in method is already linked",
  PASSWORD_LOGIN_INVALID: "Invalid username or password",
  PASSWORD_USERNAME_TAKEN: "This username is already in use",
  PASSWORD_LOGIN_NOT_LINKED: "Username and password are not set",
});

export type EmailCodeSender = (email: string, code: string, locale: "zh" | "en" | "ja") => Promise<void>;
export type LocalLoginDeps = {
  db: Db;
  limits: RateLimitStore;
  verifyTurnstile: TurnstileVerifier;
  hasher: QqHasher;
  log: Logger;
  email?: { codes: QqCodeStore; send: EmailCodeSender };
};

const code = z.string().regex(/^[0-9]{6}$/);
const identifier = z.string().regex(/^[1-9][0-9]{0,18}$/).refine(value => BigInt(value) <= 9223372036854775807n);
const captcha = z.string().min(1).max(4096);
const username = z.string().trim().regex(/^[a-z0-9][a-z0-9._-]{2,31}$/i).transform(value => value.toLowerCase());
const newPassword = z.string().min(15).max(128);
const passwordAccount = (userId: string) => and(eq(account.providerId, "password"), eq(account.userId, userId));
const email = z.string().trim().max(254).pipe(z.email()).transform(value => value.toLowerCase())
  .refine(value => !value.split("@")[1].endsWith(".invalid"));
const intent = z.enum(["login", "link"]).default("login");
const emailTtl = 300;
const enrollmentTtl = 600;
const emailCookie = "email_login_code";
const enrollCookie = "totp_enrollment";

const storedTotp = z.object({ seed: z.string().regex(/^[A-Za-z0-9_-]{27}$/), step: z.number().int().nonnegative() });
const enrollment = z.object({ seed: storedTotp.shape.seed, sessionId: z.string(), expiresAt: z.number() });
const invalidCode = () => APIError.from("UNAUTHORIZED", LOCAL_LOGIN_ERRORS.LOCAL_LOGIN_CODE_INVALID);
const alreadyLinked = () => APIError.from("CONFLICT", LOCAL_LOGIN_ERRORS.LOCAL_LOGIN_ALREADY_LINKED);
const expired = () => APIError.from("BAD_REQUEST", LOCAL_LOGIN_ERRORS.LOCAL_LOGIN_ENROLLMENT_EXPIRED);
const unavailable = () => APIError.from("SERVICE_UNAVAILABLE", LOCAL_LOGIN_ERRORS.LOCAL_LOGIN_UNAVAILABLE);
const limited = () => APIError.from("TOO_MANY_REQUESTS", LOCAL_LOGIN_ERRORS.LOCAL_LOGIN_RATE_LIMITED);
const invalidPassword = () => APIError.from("UNAUTHORIZED", LOCAL_LOGIN_ERRORS.PASSWORD_LOGIN_INVALID);

type AuthEndpointContext = Parameters<typeof getSessionFromCtx>[0];

async function recentSession(ctx: AuthEndpointContext) {
  const current = await getSessionFromCtx(ctx);
  if (!current) throw new APIError("UNAUTHORIZED", { message: "Sign in required" });
  if (current.user.status === "pending_deletion") {
    throw APIError.from("FORBIDDEN", ACCOUNT_ERROR_CODES.ACCOUNT_PENDING_DELETION);
  }
  if (!isRecentLogin(current.session.createdAt)) {
    throw APIError.from("FORBIDDEN", ACCOUNT_ERROR_CODES.REAUTH_REQUIRED);
  }
  return current;
}

// Serialize password edits per user, and check again after a concurrent session revocation.
async function lockPasswordOwner(tx: Pick<Db, "select">, userId: string, sessionId: string) {
  const [member] = await tx.select({ status: user.status }).from(user).where(eq(user.id, userId)).for("update");
  if (member?.status !== "active") {
    throw APIError.from("FORBIDDEN", ACCOUNT_ERROR_CODES.ACCOUNT_PENDING_DELETION);
  }
  const [activeSession] = await tx.select({ id: session.id }).from(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)));
  if (!activeSession) throw APIError.from("FORBIDDEN", ACCOUNT_ERROR_CODES.REAUTH_REQUIRED);
}

export function localLogin(deps: LocalLoginDeps) {
  async function limit(scope: string, value: string, window: number, max: number) {
    const key = `rl:local-login:${scope}:${await deps.hasher.qqKey(value)}`;
    const { count } = await withTimeout(deps.limits.hit(key, window), 1000).catch(() => { throw unavailable(); });
    if (!Number.isSafeInteger(count) || count < 1) throw unavailable();
    if (count > max) throw limited();
  }

  async function verifyCaptcha(ctx: { request?: Request }, token: string, action: TurnstileAction) {
    const result = await deps.verifyTurnstile(token, turnstileRemoteIp(ctx.request), action);
    if (result === "unavailable") throw unavailable();
    if (result !== "ok") throw APIError.from("FORBIDDEN", LOCAL_LOGIN_ERRORS.LOCAL_LOGIN_CAPTCHA_FAILED);
  }

  async function findTotp(publicId: string) {
    const [row] = await deps.db.select({ id: account.id, userId: account.userId, password: account.password })
      .from(account).where(and(eq(account.providerId, "totp"), eq(account.accountId, publicId))).limit(1);
    return row;
  }

  return {
    id: "local-login",
    endpoints: {
      sendEmailCode: createAuthEndpoint("/email-login/send-code", {
        method: "POST",
        body: z.object({ email, intent, turnstileToken: captcha, locale: z.enum(["zh", "en", "ja"]).default("zh") }),
      }, async ctx => {
        const delivery = deps.email;
        if (!delivery) throw unavailable();
        const body = ctx.body;
        const current = body.intent === "link" ? await recentSession(ctx) : null;
        await limit("email-ip", turnstileRemoteIp(ctx.request) ?? "unknown", 3600, 20);
        await verifyCaptcha(ctx, body.turnstileToken, TURNSTILE_ACTIONS.emailSendCode);
        if (!await delivery.codes.allowSend(await deps.hasher.qqKey(body.email))) throw limited();
        const nonce = generateRandomString(32);
        const otp = generateRandomString(6, "0-9");
        const target = `${body.intent}:${current?.session.id ?? ""}:${body.email}`;
        await delivery.codes.save(nonce, {
          qqKey: await deps.hasher.qqKey(target),
          codeHash: await deps.hasher.codeHash(nonce, target, otp),
        }, emailTtl);
        const cookie = ctx.context.createAuthCookie(emailCookie);
        await ctx.setSignedCookie(cookie.name, nonce, ctx.context.secret, { ...cookie.attributes, maxAge: emailTtl });
        ctx.context.runInBackground(delivery.send(body.email, otp, body.locale).catch(() => deps.log.error("email_login_send_failed", {})));
        return ctx.json({ sent: true as const });
      }),
      verifyEmailLoginCode: createAuthEndpoint("/email-login/verify", {
        method: "POST",
        body: z.object({ email, intent, code }),
      }, async ctx => {
        const delivery = deps.email;
        if (!delivery) throw unavailable();
        const body = ctx.body;
        const current = body.intent === "link" ? await recentSession(ctx) : null;
        await limit("email-verify-ip", turnstileRemoteIp(ctx.request) ?? "unknown", 60, 20);
        const cookie = ctx.context.createAuthCookie(emailCookie);
        const nonce = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
        if (!nonce) throw invalidCode();
        const target = `${body.intent}:${current?.session.id ?? ""}:${body.email}`;
        const attempt = await delivery.codes.claimAttempt(nonce, await deps.hasher.qqKey(target));
        if (!attempt || attempt.attempts > 5 ||
            !constantTimeEqual(await deps.hasher.codeHash(nonce, target, body.code), attempt.codeHash) ||
            !await delivery.codes.consume(nonce)) throw invalidCode();
        expireCookie(ctx, cookie);
        const adapter = ctx.context.internalAdapter;
        const identity = { providerId: "email-otp", accountId: body.email };
        const owner = await adapter.findAccountOwnerByKey(identity);
        if (current) {
          if (owner && owner.account.userId !== current.user.id) throw alreadyLinked();
          if (!owner) await adapter.linkAccount({ ...identity, userId: current.user.id });
          return ctx.json({ isNewUser: false });
        }
        if (owner && owner.kind !== "owned") throw invalidCode();
        let member = owner?.user;
        const isNewUser = !member;
        if (!member) {
          const created = await adapter.createOAuthUser(
            { name: "iNote", email: "pending@placeholder.invalid", emailVerified: false },
            identity,
          );
          member = created.user;
        }
        const session = await adapter.createSession(member.id);
        await setSessionCookie(ctx, { session, user: member });
        return ctx.json({ isNewUser });
      }),
      bindPasswordLogin: createAuthEndpoint("/password-login/bind", {
        method: "POST", body: z.object({ username, password: newPassword }),
      }, async ctx => {
        const current = await recentSession(ctx);
        await limit("password-edit", current.user.id, 600, 8);
        const password = await ctx.context.password.hash(ctx.body.password);
        await deps.db.transaction(async tx => {
          await lockPasswordOwner(tx, current.user.id, current.session.id);
          const [existing] = await tx.select({ id: account.id }).from(account)
            .where(passwordAccount(current.user.id)).limit(1);
          if (existing) throw alreadyLinked();
          const [created] = await tx.insert(account).values({
            providerId: "password", accountId: ctx.body.username, userId: current.user.id, password,
          }).onConflictDoNothing({ target: [account.providerId, account.accountId] }).returning({ id: account.id });
          if (!created) throw APIError.from("CONFLICT", LOCAL_LOGIN_ERRORS.PASSWORD_USERNAME_TAKEN);
        });
        return ctx.json({ saved: true as const });
      }),
      changePasswordLogin: createAuthEndpoint("/password-login/change-password", {
        method: "POST", body: z.object({ password: newPassword }),
      }, async ctx => {
        const current = await recentSession(ctx);
        await limit("password-edit", current.user.id, 600, 8);
        const password = await ctx.context.password.hash(ctx.body.password);
        await deps.db.transaction(async tx => {
          // Unlinking locks the account row before the user, too.
          const [credential] = await tx.select({ id: account.id }).from(account)
            .where(passwordAccount(current.user.id)).limit(1).for("update");
          if (!credential) throw APIError.from("NOT_FOUND", LOCAL_LOGIN_ERRORS.PASSWORD_LOGIN_NOT_LINKED);
          await lockPasswordOwner(tx, current.user.id, current.session.id);
          await tx.update(account).set({ password }).where(eq(account.id, credential.id));
          await tx.delete(session).where(and(eq(session.userId, current.user.id), ne(session.id, current.session.id)));
        });
        return ctx.json({ saved: true as const });
      }),
      signInWithPassword: createAuthEndpoint("/password-login/sign-in", {
        method: "POST", body: z.object({ username, password: z.string().min(1).max(128), turnstileToken: captcha }),
      }, async ctx => {
        const { username: accountId, password, turnstileToken } = ctx.body;
        await limit("password-ip", turnstileRemoteIp(ctx.request) ?? "unknown", 60, 15);
        await verifyCaptcha(ctx, turnstileToken, TURNSTILE_ACTIONS.passwordLogin);
        await limit("password-username", accountId, 300, 10);
        const [credential] = await deps.db.select({ id: account.id, userId: account.userId, password: account.password })
          .from(account).where(and(eq(account.providerId, "password"), eq(account.accountId, accountId))).limit(1);
        if (!credential?.password) {
          // Match Better Auth's unknown-user path so a missing username also pays the hashing cost.
          await ctx.context.password.hash(password);
          throw invalidPassword();
        }
        if (!await ctx.context.password.verify({ hash: credential.password, password })) throw invalidPassword();
        const adapter = ctx.context.internalAdapter;
        const member = await adapter.findUserById(credential.userId);
        if (!member) throw invalidPassword();
        const issued = await adapter.createSession(member.id);
        // A password reset or unlink can race verification. Never issue a cookie for that session.
        const [unchanged] = await deps.db.select({ id: account.id }).from(account)
          .where(and(eq(account.id, credential.id), eq(account.password, credential.password)));
        if (!unchanged) {
          await adapter.deleteSession(issued.token);
          throw invalidPassword();
        }
        await setSessionCookie(ctx, { session: issued, user: member });
        return ctx.json({ isNewUser: false as const });
      }),
      beginTotpEnrollment: createAuthEndpoint("/totp-login/begin-enrollment", { method: "POST" }, async ctx => {
        const current = await recentSession(ctx);
        await limit("totp-enroll", current.user.id, 600, 5);
        const [identity] = await deps.db.select({ publicId: userPublicIds.publicId })
          .from(userPublicIds).where(eq(userPublicIds.userId, current.user.id)).limit(1);
        if (!identity) throw unavailable();
        const publicId = String(identity.publicId);
        if (await findTotp(publicId)) throw alreadyLinked();
        const { seed, setupKey } = newTotpKey();
        const payload = { seed, sessionId: current.session.id, expiresAt: Date.now() + enrollmentTtl * 1000 };
        const cookie = ctx.context.createAuthCookie(enrollCookie);
        await ctx.setSignedCookie(cookie.name, await symmetricEncrypt({ key: ctx.context.secret, data: JSON.stringify(payload) }),
          ctx.context.secret, { ...cookie.attributes, maxAge: enrollmentTtl });
        const issuer = "iNote";
        const params = new URLSearchParams({ secret: setupKey, issuer, digits: "6", period: "30", algorithm: "SHA1" });
        ctx.setHeader("Cache-Control", "no-store");
        return ctx.json({ setupKey, uri: `otpauth://totp/${issuer}:${publicId}?${params}` });
      }),
      confirmTotpEnrollment: createAuthEndpoint("/totp-login/confirm-enrollment", {
        method: "POST", body: z.object({ code }),
      }, async ctx => {
        const current = await recentSession(ctx);
        await limit("totp-confirm", current.user.id, 600, 10);
        const cookie = ctx.context.createAuthCookie(enrollCookie);
        const challenge = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
        if (!challenge) throw expired();
        const decoded: unknown = await symmetricDecrypt({ key: ctx.context.secret, data: challenge })
          .then(raw => JSON.parse(raw), () => null);
        const pending = enrollment.safeParse(decoded);
        if (!pending.success || pending.data.sessionId !== current.session.id || pending.data.expiresAt <= Date.now()) throw expired();
        const { seed } = pending.data;
        const step = matchingTotpStep(seed, ctx.body.code, Date.now());
        if (step === null) throw invalidCode();

        const password = await symmetricEncrypt({ key: ctx.context.secret, data: JSON.stringify({ seed, step }) });
        const created = await deps.db.transaction(async tx => {
          const [locked] = await tx.select({ status: user.status }).from(user)
            .where(eq(user.id, current.user.id)).for("update");
          if (locked?.status !== "active") throw APIError.from("FORBIDDEN", ACCOUNT_ERROR_CODES.ACCOUNT_PENDING_DELETION);
          const [identity] = await tx.select({ publicId: userPublicIds.publicId }).from(userPublicIds)
            .where(eq(userPublicIds.userId, current.user.id)).limit(1);
          if (!identity) throw unavailable();
          return tx.insert(account).values({ providerId: "totp", accountId: String(identity.publicId), userId: current.user.id, password })
            .onConflictDoNothing({ target: [account.providerId, account.accountId] }).returning({ id: account.id });
        });
        if (!created.length) throw alreadyLinked();
        expireCookie(ctx, cookie);
        return ctx.json({ enabled: true as const });
      }),
      signInWithTotp: createAuthEndpoint("/totp-login/verify", {
        method: "POST", body: z.object({ publicId: identifier, code, turnstileToken: captcha }),
      }, async ctx => {
        const { publicId, code, turnstileToken } = ctx.body;
        await limit("totp-ip", turnstileRemoteIp(ctx.request) ?? "unknown", 60, 15);
        await verifyCaptcha(ctx, turnstileToken, TURNSTILE_ACTIONS.totpLogin);
        await limit("totp-account", publicId, 300, 8);
        const credential = await findTotp(publicId);
        if (!credential?.password) throw invalidCode();
        const decrypted: unknown = await symmetricDecrypt({ key: ctx.context.secret, data: credential.password })
          .then(raw => JSON.parse(raw), () => null);
        const stored = storedTotp.safeParse(decrypted);
        if (!stored.success) throw invalidCode();
        const step = matchingTotpStep(stored.data.seed, code, Date.now());
        if (step === null || step <= stored.data.step) throw invalidCode();
        const password = await symmetricEncrypt({ key: ctx.context.secret, data: JSON.stringify({ seed: stored.data.seed, step }) });
        const consumed = await deps.db.update(account).set({ password })
          .where(and(eq(account.id, credential.id), eq(account.password, credential.password)))
          .returning({ id: account.userId });
        if (!consumed.length) throw invalidCode();
        const adapter = ctx.context.internalAdapter;
        const member = await adapter.findUserById(credential.userId);
        if (!member) throw invalidCode();
        const session = await adapter.createSession(member.id);
        await setSessionCookie(ctx, { session, user: member });
        return ctx.json({ isNewUser: false });
      }),
    },
    $ERROR_CODES: LOCAL_LOGIN_ERRORS,
  } satisfies BetterAuthPlugin;
}

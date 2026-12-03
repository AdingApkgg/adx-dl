import type { Context } from "hono";
import { getSignedCookie, setSignedCookie } from "hono/cookie";
import type { PresenceService } from "./service";

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export async function readPresenceCookie(c: Context, presence: PresenceService) {
  const value = await getSignedCookie(c, presence.cookieSecret, presence.cookieName);
  return typeof value === "string" && uuidV4.test(value) ? value : null;
}

export async function writePresenceCookie(c: Context, presence: PresenceService, guest: string) {
  await setSignedCookie(c, presence.cookieName, guest, presence.cookieSecret, {
    httpOnly: true, secure: presence.secure, sameSite: "Lax", path: "/",
  });
}

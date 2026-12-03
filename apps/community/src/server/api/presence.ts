import { Hono } from "hono";
import type { PresenceCount } from "@/shared/presence";
import type { AppEnv } from "../app-env";
import { jsonError } from "../errors";
import { readPresenceCookie, writePresenceCookie } from "../presence/cookie";

export const presenceRoutes = new Hono<AppEnv>().post("/heartbeat", async c => {
  c.header("Cache-Control", "private, no-store");
  const presence = c.get("services").presence;
  if (!presence) return jsonError(c, 503, "PRESENCE_UNAVAILABLE", "Online count unavailable");
  const fetchSite = c.req.header("sec-fetch-site");
  if (c.req.header("origin") !== presence.origin || (fetchSite && fetchSite !== "same-origin"))
    return jsonError(c, 403, "CSRF_ORIGIN_MISMATCH", "Origin does not match this site");

  const cookie = await readPresenceCookie(c, presence);
  const guest = cookie ?? crypto.randomUUID();
  let online: number;
  try {
    online = await presence.heartbeat(c.get("auth")?.user.id ?? null, guest);
  } catch {
    return jsonError(c, 503, "PRESENCE_UNAVAILABLE", "Online count unavailable");
  }
  if (!cookie) await writePresenceCookie(c, presence, guest);
  return c.json<PresenceCount>({ online });
});

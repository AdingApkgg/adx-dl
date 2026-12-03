import { and, eq, gt, inArray, sql } from "drizzle-orm";
import type { WSEvents } from "hono/ws";
import type { WebSocket } from "ws";
import type { AuthSession } from "../auth/auth";
import type { Db } from "../db/client";
import { session, user } from "../db/schema/auth";
import { createRoomRealtime } from "./realtime";

export function createRoomLive(db: Db) {
  const realtime = createRoomRealtime(async ids => {
    const activeSessions = await db.select({ id: session.id, accountId: session.userId, status: user.status }).from(session)
      .innerJoin(user, eq(user.id, session.userId))
      .where(and(inArray(session.id, ids), gt(session.expiresAt, sql`now()`)));
    return new Map(activeSessions.map(row => [row.id, { accountId: row.accountId, active: row.status === "active" }]));
  });

  function events(auth: AuthSession): WSEvents {
    let remove: (() => void) | undefined;
    let pongReceived = true;
    return {
      onOpen(_event, socket) {
        const raw = socket.raw as WebSocket | undefined;
        raw?.on("pong", () => { pongReceived = true; });
        remove = realtime.connect({ accountId: auth.user.id, sessionId: auth.session.id }, {
          send(frame) {
            if ((raw?.bufferedAmount ?? 0) > 32 * 1024) throw new Error("Room socket buffer is full");
            socket.send(frame);
          },
          close(code) { socket.close(code); },
          ping() {
            if (!raw) return true;
            if (!pongReceived) return false;
            pongReceived = false;
            raw.ping();
            return true;
          },
        });
      },
      onMessage(_event, socket) { remove?.(); socket.close(1008); },
      onClose() { remove?.(); },
      onError() { remove?.(); },
    };
  }

  return { ...realtime, events };
}

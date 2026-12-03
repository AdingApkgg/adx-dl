import { and, eq, gt, sql } from "drizzle-orm";
import type { WSEvents } from "hono/ws";
import type { WebSocket } from "ws";
import type { AuthSession } from "../auth/auth";
import type { Db } from "../db/client";
import { session, user } from "../db/schema/auth";
import { chatRealtime } from "./realtime";

export function chatLiveEvents(auth: AuthSession, db: Db): WSEvents {
  let remove: (() => void) | undefined;
  const accountId = auth.user.id;
  const sessionId = auth.session.id;
  return {
    onOpen(_event, socket) {
      remove = chatRealtime.connect(accountId, {
        send(frame) {
          if (((socket.raw as WebSocket | undefined)?.bufferedAmount ?? 0) > 32 * 1024) {
            throw new Error("Chat socket buffer is full");
          }
          socket.send(frame);
        },
        close(code) { socket.close(code); },
        async verify() {
          const [current] = await db.select({ id: session.id }).from(session)
            .innerJoin(user, eq(user.id, session.userId))
            .where(and(eq(session.id, sessionId), eq(session.userId, accountId),
              eq(user.status, "active"), gt(session.expiresAt, sql`now()`))).limit(1);
          return Boolean(current);
        },
      });
    },
    onMessage(_event, socket) {
      remove?.();
      socket.close(1008);
    },
    onClose() { remove?.(); },
    onError() { remove?.(); },
  };
}

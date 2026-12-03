import type { Context } from "hono";

import type { ProfileObservation } from "@/shared/live-profile";
import type { AppEnv } from "../app-env";
import type { Db } from "../db/client";
import { getContentObservations, insertContentObservation, prepareProfileObservation } from "../services/profile";
import type { DbTransaction } from "../storage/contracts";

type ContentKind = "topic" | "message" | "room" | "chat";
export type CaptureContentObservation = (transaction: DbTransaction, kind: ContentKind, subjectId: string) => Promise<void>;

export async function prepareContentObservation(c: Context<AppEnv>, userId: string): Promise<CaptureContentObservation | undefined> {
  const pending = await prepareProfileObservation(c.get("services"), userId, {
    ip: c.get("locationClientIp"),
    userAgent: c.req.header("user-agent"),
  });
  if (!pending) return undefined;
  return (tx, kind, subjectId) => insertContentObservation(tx, kind, subjectId, userId, pending);
}

export async function attachContentObservations<T extends object>(
  db: Db | DbTransaction,
  kind: ContentKind,
  items: T[],
  subjectId: (item: T) => string | null,
): Promise<(T & { profileObservation?: ProfileObservation })[]> {
  const ids = items.flatMap(item => {
    const id = subjectId(item);
    return id === null ? [] : [id];
  });
  if (!ids.length) return items;
  const observations = await getContentObservations(db, kind, ids);

  return items.map(item => {
    const id = subjectId(item);
    const profileObservation = id === null ? undefined : observations.get(id);
    return profileObservation ? { ...item, profileObservation } : item;
  });
}

import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { ROOM_MESSAGE_MAX, ROOM_PAGE_SIZE, type RoomMessage, type RoomMessagesPage } from "@/shared/room";
import type { Db } from "../db/client";
import { roomMessages, storageJournalProgress, user, userPublicIds } from "../db/schema";
import { attachContentObservations, type CaptureContentObservation } from "../location/content-profile";
import { requireActiveSocialUser, withSocialUser } from "../services/social-page";
import type { DbTransaction } from "../storage/contracts";
import { StorageUnavailableError } from "../storage/errors";

const SEND_LIMIT = 12;
const identityFields = { publicId: userPublicIds.publicId, name: user.name, image: user.image };
const exportedIdentity = sql`${userPublicIds.journalSequence} <= coalesce((select ${storageJournalProgress.exportedSequence}
  from ${storageJournalProgress} where ${storageJournalProgress.id}='global'), 0)`;
type Identity = { publicId: bigint; name: string; image: string | null };
type VisibleMessage = { sequence: number; senderId: string; text: string; createdAt: Date };

function dto(row: VisibleMessage, identity: Identity, viewerId: string): RoomMessage {
  return { sequence: row.sequence, sender: { publicId: identity.publicId.toString(), name: identity.name, image: identity.image },
    authoredByMe: row.senderId === viewerId, text: row.text, createdAt: row.createdAt.toISOString() };
}

function roomText(value: string): string {
  const normalized = value.replace(/\r\n?/gu, "\n").trim();
  if (!normalized || [...normalized].length > ROOM_MESSAGE_MAX || /[^\P{Cc}\t\n]|\p{Cs}/u.test(normalized))
    throw new HTTPException(400, { message: "Invalid room message" });
  return normalized;
}

async function senderIdentity(db: DbTransaction, id: string): Promise<Identity> {
  const [identity] = await db.select(identityFields).from(user)
    .innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .where(and(eq(user.id, id), eq(user.status, "active"), exportedIdentity));
  if (!identity) throw new StorageUnavailableError();
  return identity;
}

export async function listRoomMessages(db: Db, userId: string, before?: number): Promise<RoomMessagesPage> {
  await requireActiveSocialUser(db, userId);
  const rows = await db.select({ ...identityFields, sequence: roomMessages.sequence, senderId: roomMessages.senderId,
    text: roomMessages.text, createdAt: roomMessages.createdAt }).from(roomMessages)
    .innerJoin(user, eq(user.id, roomMessages.senderId))
    .innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .where(and(eq(user.status, "active"), exportedIdentity, isNull(roomMessages.removedAt),
      sql`exists (select 1 from "user" viewer where viewer.id=${userId} and viewer.status='active')`,
      before === undefined ? undefined : lt(roomMessages.sequence, before)))
    .orderBy(desc(roomMessages.sequence)).limit(ROOM_PAGE_SIZE + 1);
  const messages = rows.slice(0, ROOM_PAGE_SIZE).reverse().map(row => dto({ ...row, text: row.text! }, row, userId));
  return { messages: await attachContentObservations(db, "room", messages, row => String(row.sequence)), nextBefore: rows.length > ROOM_PAGE_SIZE ? messages[0]!.sequence : null };
}

export async function sendRoomMessage(db: Db, userId: string, input: { clientId: string; text: string }, capture?: CaptureContentObservation) {
  const text = roomText(input.text);
  return withSocialUser(db, userId, async tx => {
    const sender = await senderIdentity(tx, userId);
    const [previous] = await tx.select().from(roomMessages)
      .where(and(eq(roomMessages.senderId, userId), eq(roomMessages.clientId, input.clientId))).for("share");
    // Removed messages keep only their retry keys, so a stale request cannot restore the body.
    if (previous) {
      if (previous.text !== text) throw new HTTPException(409, { message: "Room message no longer matches this request" });
      const [message] = await attachContentObservations(tx, "room", [dto({ ...previous, text }, sender, userId)], row => String(row.sequence));
      return { message: message!, created: false };
    }
    const [recent] = await tx.select({ count: sql<number>`count(*)::int` }).from(roomMessages)
      .where(and(eq(roomMessages.senderId, userId), sql`${roomMessages.createdAt} > clock_timestamp() - interval '1 minute'`));
    if (recent.count >= SEND_LIMIT) throw new HTTPException(429, { message: "Room message limit reached" });
    const [message] = await tx.insert(roomMessages).values({ senderId: userId, clientId: input.clientId, text }).returning();
    await capture?.(tx, "room", String(message.sequence));
    const [result] = await attachContentObservations(tx, "room", [dto({ ...message, text }, sender, userId)], row => String(row.sequence));
    return { message: result!, created: true };
  });
}

export async function removeRoomMessage(db: Db, userId: string, sequence: number, staff: boolean): Promise<boolean> {
  return withSocialUser(db, userId, async tx => {
    const [message] = await tx.select({ senderId: roomMessages.senderId, removedAt: roomMessages.removedAt }).from(roomMessages)
      .where(eq(roomMessages.sequence, sequence)).for("update");
    if (!message || (message.senderId !== userId && !staff)) throw new HTTPException(404);
    if (message.removedAt) return false;
    await tx.update(roomMessages).set({ text: null, removedAt: sql`clock_timestamp()` }).where(eq(roomMessages.sequence, sequence));
    return true;
  });
}

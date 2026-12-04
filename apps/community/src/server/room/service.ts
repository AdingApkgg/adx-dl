import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import {
  ROOM_MENTION_MAX, ROOM_MESSAGE_MAX, ROOM_PAGE_SIZE, ROOM_REACTIONS,
  type RoomEmoji, type RoomIdentity, type RoomMessage, type RoomMessageInput, type RoomMessagesPage, type RoomReaction,
} from "@/shared/room";
import type { Db } from "../db/client";
import { profileObservations, roomMessageReactions, roomMessageRecipients, roomMessages, user, userPublicIds } from "../db/schema";
import { socialNotificationAllowed } from "../following/preferences";
import { attachContentObservations, type CaptureContentObservation } from "../location/content-profile";
import { requireActiveSocialUser, withSocialUser } from "../services/social-page";
import { notBlockedBetween, socialJournalExported } from "../services/social-privacy";
import type { DbTransaction } from "../storage/contracts";
import { StorageUnavailableError } from "../storage/errors";

const SEND_LIMIT = 12;
const identityFields = { publicId: userPublicIds.publicId, name: user.name, image: user.image };
const exportedIdentity = sql`${userPublicIds.journalSequence} <= ${socialJournalExported}`;
type Identity = { publicId: bigint; name: string; image: string | null };
type StoredMessage = typeof roomMessages.$inferSelect;
type RoomDb = Db | DbTransaction;
type HistoryInput = { before?: number; around?: number; q?: string };

function identityDto(identity: Identity): RoomIdentity {
  return { publicId: identity.publicId.toString(), name: identity.name, image: identity.image };
}
function dto(row: StoredMessage, identity: Identity, viewerId: string): RoomMessage {
  return {
    sequence: row.sequence, sender: identityDto(identity), authoredByMe: row.senderId === viewerId,
    text: row.text!, format: row.bodyFormat, createdAt: row.createdAt.toISOString(), editedAt: row.editedAt?.toISOString() ?? null, revision: row.revision,
  };
}

function roomText(value: string) {
  const normalized = value.replace(/\r\n?/gu, "\n").trim();
  if (!normalized || [...normalized].length > ROOM_MESSAGE_MAX || /[^\P{Cc}\t\n]|\p{Cs}/u.test(normalized)) {
    throw new HTTPException(400, { message: "Invalid room message" });
  }
  return normalized;
}

function mentionIds(mentions: string[]) {
  if (mentions.length > ROOM_MENTION_MAX || mentions.some(id => !/^[1-9]\d{0,18}$/u.test(id) || BigInt(id) > 9_223_372_036_854_775_807n)) {
    throw new HTTPException(400, { message: "Invalid room mentions" });
  }
  return [...new Set(mentions)].sort();
}

function requestHash(text: string, replyTo: number | null, mentions: string[]) {
  return createHash("sha256").update(JSON.stringify([text, replyTo, mentions])).digest("hex");
}

function visibleMessages(db: RoomDb) {
  return db.select({ message: roomMessages, identity: identityFields }).from(roomMessages)
    .innerJoin(user, eq(user.id, roomMessages.senderId)).innerJoin(userPublicIds, eq(userPublicIds.userId, user.id)).$dynamic();
}
function visible() { return and(eq(user.status, "active"), exportedIdentity, isNull(roomMessages.removedAt)); }

async function senderIdentity(db: DbTransaction, id: string): Promise<Identity> {
  const [identity] = await db.select(identityFields).from(user)
    .innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .where(and(eq(user.id, id), eq(user.status, "active"), exportedIdentity));
  if (!identity) throw new StorageUnavailableError();
  return identity;
}

async function enrich(db: RoomDb, rows: { message: StoredMessage; identity: Identity }[], viewerId: string): Promise<RoomMessage[]> {
  if (!rows.length) return [];
  const sequences = rows.map(row => row.message.sequence);
  const anchors = [...new Set(rows.flatMap(({ message }) => message.replyToSequence === null ? [] : [message.replyToSequence]))];
  const [quoted, mentions, reactions] = await Promise.all([
    anchors.length ? visibleMessages(db).where(and(visible(), inArray(roomMessages.sequence, anchors))) : [],
    db.select({ ...identityFields, sequence: roomMessageRecipients.messageSequence }).from(roomMessageRecipients)
      .innerJoin(user, eq(user.id, roomMessageRecipients.userId)).innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
      .where(and(inArray(roomMessageRecipients.messageSequence, sequences), eq(roomMessageRecipients.mentioned, true),
        eq(user.status, "active"), exportedIdentity)).orderBy(asc(userPublicIds.publicId)),
    db.select({ sequence: roomMessageReactions.messageSequence, emoji: roomMessageReactions.emoji,
      count: sql<number>`count(*)::int`, reactedByMe: sql<boolean>`bool_or(${roomMessageReactions.userId}=${viewerId})` })
      .from(roomMessageReactions).innerJoin(user, eq(user.id, roomMessageReactions.userId))
      .where(and(inArray(roomMessageReactions.messageSequence, sequences), eq(user.status, "active")))
      .groupBy(roomMessageReactions.messageSequence, roomMessageReactions.emoji),
  ]);
  const quotes = new Map(quoted.map(row => [row.message.sequence, row]));
  const mentionsByMessage = Map.groupBy(mentions, row => row.sequence);
  const reactionsByMessage = Map.groupBy(reactions, row => row.sequence);
  const messages = rows.map(({ message, identity }) => {
    const seq = message.replyToSequence, original = seq === null ? undefined : quotes.get(seq);
    const reactionItems = reactionsByMessage.get(message.sequence) ?? [];
    return {
      ...dto(message, identity, viewerId),
      replyTo: seq === null ? null : { sequence: seq, sender: original ? identityDto(original.identity) : null,
        text: original?.message.text ?? null },
      mentions: (mentionsByMessage.get(message.sequence) ?? []).map(identityDto),
      reactions: ROOM_REACTIONS.flatMap(emoji => {
        const found = reactionItems.find(item => item.emoji === emoji);
        return found ? [{ emoji, count: found.count, reactedByMe: found.reactedByMe } satisfies RoomReaction] : [];
      }),
    };
  });
  return attachContentObservations(db, "room", messages, row => String(row.sequence));
}

export async function listRoomMessages(db: Db, userId: string, input: number | HistoryInput = {}): Promise<RoomMessagesPage> {
  await requireActiveSocialUser(db, userId);
  const { before, around, q } = typeof input === "number" ? { before: input } : input;
  const filter = and(visible(), sql`exists (select 1 from "user" viewer where viewer.id=${userId} and viewer.status='active')`,
    q ? sql`strpos(lower(${roomMessages.text}),lower(${q})) > 0` : undefined);
  if (around !== undefined) {
    const [older, newer] = await Promise.all([
      visibleMessages(db).where(and(filter, lt(roomMessages.sequence, around))).orderBy(desc(roomMessages.sequence)).limit(26),
      visibleMessages(db).where(and(filter, sql`${roomMessages.sequence} >= ${around}`)).orderBy(asc(roomMessages.sequence)).limit(25),
    ]);
    if (newer[0]?.message.sequence !== around) throw new HTTPException(404);
    const entries = [...older.slice(0, 25).reverse(), ...newer];
    return { messages: await enrich(db, entries, userId), nextBefore: older.length > 25 ? entries[0]!.message.sequence : null };
  }
  const rows = await visibleMessages(db).where(and(filter, before === undefined ? undefined : lt(roomMessages.sequence, before)))
    .orderBy(desc(roomMessages.sequence)).limit(ROOM_PAGE_SIZE + 1);
  const messages = await enrich(db, rows.slice(0, ROOM_PAGE_SIZE).reverse(), userId);
  return { messages, nextBefore: rows.length > ROOM_PAGE_SIZE ? messages[0]!.sequence : null };
}

export async function findRoomPeople(db: Db, actor: string, q: string): Promise<RoomIdentity[]> {
  await requireActiveSocialUser(db, actor);
  const rows = await db.select(identityFields).from(user).innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .where(and(eq(user.status, "active"), exportedIdentity, sql`${user.id}<>${actor}`, notBlockedBetween(actor, user.id),
      sql`(strpos(lower(${user.name}),lower(${q}))>0 or ${userPublicIds.publicId}::text=${q})`))
    .orderBy(sql`lower(${user.name})=lower(${q}) desc`, asc(user.name), asc(userPublicIds.publicId)).limit(8);
  return rows.map(identityDto);
}

async function linkedReply(tx: DbTransaction, sequence: number | undefined) {
  if (sequence === undefined) return null;
  const [row] = await visibleMessages(tx).where(and(visible(), eq(roomMessages.sequence, sequence))).for("share", { of: roomMessages });
  if (!row) throw new HTTPException(409, { message: "Room reply target is unavailable" });
  return row.message;
}

async function addRecipients(tx: DbTransaction, actor: string, messageSequence: number, reply: StoredMessage | null, mentions: string[]) {
  if (!reply && !mentions.length) return;
  const explicit = mentions.length ? inArray(userPublicIds.publicId, mentions.map(value => BigInt(value))) : sql`false`;
  const people = await tx.select({ id: user.id, publicId: userPublicIds.publicId,
    notify: socialNotificationAllowed(user.id, "reply").mapWith(Boolean) })
    .from(user).innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .where(and(eq(user.status, "active"), exportedIdentity, sql`${user.id}<>${actor}`, notBlockedBetween(actor, user.id),
      sql`(${explicit} or ${user.id}=${reply?.senderId ?? null})`));
  const byPublicId = new Set(people.map(person => String(person.publicId)));
  if (mentions.some(id => !byPublicId.has(id))) throw new HTTPException(400, { message: "Room mentions unavailable" });
  if (people.length) await tx.insert(roomMessageRecipients).values(people.map(person => ({
    userId: person.id, messageSequence, mentioned: mentions.includes(String(person.publicId)), notify: person.notify,
  })));
}

export async function sendRoomMessage(db: Db, userId: string, input: RoomMessageInput, capture?: CaptureContentObservation) {
  const text = roomText(input.text), mentions = mentionIds(input.mentions ?? []);
  const hash = requestHash(text, input.replyTo ?? null, mentions);
  return withSocialUser(db, userId, async tx => {
    const sender = await senderIdentity(tx, userId);
    const [previous] = await tx.select().from(roomMessages)
      .where(and(eq(roomMessages.senderId, userId), eq(roomMessages.clientId, input.clientId))).for("share");
    // Retries of the original send preserve edits and never restore a removed message.
    if (previous) {
      if (previous.text === null || (previous.initialRequestHash ?? requestHash(previous.text, null, [])) !== hash) {
        throw new HTTPException(409, { message: "Room message no longer matches this request" });
      }
      const [message] = await enrich(tx, [{ message: previous, identity: sender }], userId);
      return { message: message!, created: false };
    }
    const [recent] = await tx.select({ count: sql<number>`count(*)::int` }).from(roomMessages)
      .where(and(eq(roomMessages.senderId, userId), sql`${roomMessages.createdAt} > clock_timestamp() - interval '1 minute'`));
    if (recent.count >= SEND_LIMIT) throw new HTTPException(429, { message: "Room message limit reached" });
    const reply = await linkedReply(tx, input.replyTo);
    const [message] = await tx.insert(roomMessages).values({ senderId: userId, clientId: input.clientId, text,
      replyToSequence: reply?.sequence, initialRequestHash: hash }).returning();
    await addRecipients(tx, userId, message.sequence, reply, mentions);
    await capture?.(tx, "room", String(message.sequence));
    const [result] = await enrich(tx, [{ message, identity: sender }], userId);
    return { message: result!, created: true };
  }, "no key update"); // Compatible with recipient foreign keys when two users mention each other.
}

export async function editRoomMessage(db: Db, userId: string, sequence: number, input: { text: string; revision: number }) {
  const text = roomText(input.text);
  return withSocialUser(db, userId, async tx => {
    const [row] = await tx.select().from(roomMessages)
      .where(and(eq(roomMessages.sequence, sequence), eq(roomMessages.senderId, userId), isNull(roomMessages.removedAt))).for("update");
    if (!row) throw new HTTPException(404);
    if (row.revision !== input.revision || row.revision >= 2_147_483_647) throw new HTTPException(409);
    if (row.text === text) return false;
    await tx.update(roomMessages).set({ text, bodyFormat: "markdown", revision: row.revision + 1, editedAt: sql`clock_timestamp()`,
      initialRequestHash: row.initialRequestHash ?? requestHash(row.text!, null, []) }).where(eq(roomMessages.sequence, sequence));
    return true;
  });
}

export async function setRoomReaction(db: Db, userId: string, sequence: number, emoji: RoomEmoji, active: boolean) {
  return withSocialUser(db, userId, async tx => {
    await linkedReply(tx, sequence);
    const values = { messageSequence: sequence, userId, emoji };
    const result = active
      ? await tx.insert(roomMessageReactions).values(values).onConflictDoNothing().returning()
      : await tx.delete(roomMessageReactions).where(and(eq(roomMessageReactions.messageSequence, sequence),
        eq(roomMessageReactions.userId, userId), eq(roomMessageReactions.emoji, emoji))).returning();
    return result.length > 0;
  });
}

export async function removeRoomMessage(db: Db, userId: string, sequence: number, staff: boolean): Promise<boolean> {
  return withSocialUser(db, userId, async tx => {
    const [message] = await tx.select({ senderId: roomMessages.senderId, removedAt: roomMessages.removedAt }).from(roomMessages)
      .where(eq(roomMessages.sequence, sequence)).for("update");
    if (!message || (message.senderId !== userId && !staff)) throw new HTTPException(404);
    if (message.removedAt) return false;
    await tx.update(roomMessages).set({ text: null, removedAt: sql`clock_timestamp()` }).where(eq(roomMessages.sequence, sequence));
    await tx.delete(roomMessageRecipients).where(eq(roomMessageRecipients.messageSequence, sequence));
    await tx.delete(roomMessageReactions).where(eq(roomMessageReactions.messageSequence, sequence));
    await tx.delete(profileObservations).where(and(eq(profileObservations.kind, "room"), eq(profileObservations.subjectId, String(sequence))));
    return true;
  });
}

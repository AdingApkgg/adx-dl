import { beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { roomMessages, user, userPublicIds } from "../db/schema";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";
import { listNotifications, readNotifications } from "../discussions/notifications";
import type { StorageContext } from "../storage/contracts";
import { exportTestUserIds } from "../testing/user-public-ids";
import { editRoomMessage, findRoomPeople, listRoomMessages, removeRoomMessage, sendRoomMessage, setRoomReaction } from "./service";

const db = () => testDbHandle().db;
async function account(name: string) {
  const id = crypto.randomUUID();
  await db().insert(user).values({ id, name, email: `${id}@placeholder.invalid` });
  const [reservation] = await db().select().from(userPublicIds).where(eq(userPublicIds.userId, id));
  return { id, publicId: reservation.publicId.toString() };
}
beforeAll(resetTestDatabase, 30000);

test("room requires an active member and exposes only the exported public identity", async () => {
  const sender = await account("Sender"), viewer = await account("Viewer");
  const input = { clientId: crypto.randomUUID(), text: " Hello\r\nworld " };
  await expect(sendRoomMessage(db(), sender.id, input)).rejects.toMatchObject({ status: 503 });
  await exportTestUserIds();
  const [sent, retry] = await Promise.all([sendRoomMessage(db(), sender.id, input), sendRoomMessage(db(), sender.id, input)]);
  expect([sent.created, retry.created].sort()).toEqual([false, true]);
  expect(sent.message).toEqual(retry.message);
  expect(sent.message).toMatchObject({ text: "Hello\nworld", authoredByMe: true });
  const visible = (await listRoomMessages(db(), viewer.id)).messages.find(message => message.sequence === sent.message.sequence);
  expect(visible).toMatchObject({ authoredByMe: false, sender: { publicId: sender.publicId, name: "Sender" } });
  expect(Object.keys(visible!.sender).sort()).toEqual(["image", "name", "publicId"]);
  await expect(sendRoomMessage(db(), sender.id, { ...input, text: "other" })).rejects.toMatchObject({ status: 409 });
  await expect(sendRoomMessage(db(), sender.id, { clientId: crypto.randomUUID(), text: "\0" })).rejects.toMatchObject({ status: 400 });
  await expect(removeRoomMessage(db(), viewer.id, sent.message.sequence, false)).rejects.toMatchObject({ status: 404 });
  await db().update(user).set({ status: "pending_deletion" }).where(eq(user.id, sender.id));
  await expect(listRoomMessages(db(), sender.id)).rejects.toMatchObject({ status: 403 });
  expect((await listRoomMessages(db(), viewer.id)).messages.some(message => message.sequence === sent.message.sequence)).toBe(false);
  await db().delete(user).where(eq(user.id, sender.id));
  expect(await db().select().from(roomMessages).where(eq(roomMessages.sequence, sent.message.sequence))).toEqual([]);
});

test("admin removal clears the body and cannot be reversed by a send retry", async () => {
  const sender = await account("Sender"), staff = await account("Staff");
  await exportTestUserIds();
  const input = { clientId: crypto.randomUUID(), text: "Remove this" };
  const { message } = await sendRoomMessage(db(), sender.id, input);
  expect(await removeRoomMessage(db(), staff.id, message.sequence, true)).toBe(true);
  expect(await removeRoomMessage(db(), staff.id, message.sequence, true)).toBe(false);
  const [row] = await db().select().from(roomMessages).where(eq(roomMessages.sequence, message.sequence));
  expect(row.text).toBeNull();
  await expect(sendRoomMessage(db(), sender.id, input)).rejects.toMatchObject({ status: 409 });
});

test("room history is bounded, uses stable cursors, and rate limits new messages across deletion", async () => {
  const sender = await account("Sender"), other = await account("Other");
  await exportTestUserIds();
  await db().insert(roomMessages).values(Array.from({ length: 54 }, (_, index) => ({
    senderId: sender.id, clientId: crypto.randomUUID(), text: `History ${index}`, createdAt: new Date(Date.now() - 120_000),
  })));
  const first = await listRoomMessages(db(), other.id);
  expect(first.messages).toHaveLength(50);
  expect(first.nextBefore).toBe(first.messages[0]!.sequence);
  const second = await listRoomMessages(db(), other.id, first.nextBefore!);
  expect(second.messages.map(message => message.text).slice(-4)).toEqual(["History 0", "History 1", "History 2", "History 3"]);
  expect(second.messages.every(message => message.sequence < first.messages[0]!.sequence)).toBe(true);
  for (let i = 0; i < 12; i++) {
    const { message } = await sendRoomMessage(db(), sender.id, { clientId: crypto.randomUUID(), text: `New ${i}` });
    if (i === 0) expect(await removeRoomMessage(db(), sender.id, message.sequence, false)).toBe(true);
  }
  await expect(sendRoomMessage(db(), sender.id, { clientId: crypto.randomUUID(), text: "Too fast" })).rejects.toMatchObject({ status: 429 });
  expect((await sendRoomMessage(db(), other.id, { clientId: crypto.randomUUID(), text: "Independent account" })).created).toBe(true);
});

test("a reply and an explicit mention deliver one owned, jumpable notice; removal hides the quote", async () => {
  const author = await account("Reply fixture author"), replier = await account("Reply fixture replier");
  const outsider = await account("Reply fixture outsider");
  await exportTestUserIds();
  const original = await sendRoomMessage(db(), author.id, { clientId: crypto.randomUUID(), text: "Original quote" });
  const input = { clientId: crypto.randomUUID(), text: "Reply text", replyTo: original.message.sequence,
    mentions: [author.publicId, author.publicId] };
  const results = await Promise.all([sendRoomMessage(db(), replier.id, input), sendRoomMessage(db(), replier.id, input)]);
  expect(results.filter(result => result.created)).toHaveLength(1);
  const sequence = results[0].message.sequence;
  expect(results[0].message).toMatchObject({ replyTo: { sequence: original.message.sequence, text: "Original quote" },
    mentions: [{ publicId: author.publicId }] });
  const ctx = { db: db() } as StorageContext;
  const inbox = await listNotifications(ctx, author.id, { kind: "room_mention", unread: true });
  expect(inbox.unreadCount).toBe(1);
  expect(inbox.items).toHaveLength(1);
  expect(inbox.items[0]).toMatchObject({ roomSenderName: "Reply fixture replier", href: `/room?at=${sequence}#room-message-${sequence}` });
  expect((await listNotifications(ctx, replier.id, { kind: "room_mention" })).items).toEqual([]);
  await readNotifications(ctx, outsider.id, [inbox.items[0].id]);
  expect((await listNotifications(ctx, author.id, { kind: "room_mention", unread: true })).items).toHaveLength(1);
  await readNotifications(ctx, author.id, [inbox.items[0].id]);
  expect((await listNotifications(ctx, author.id, { kind: "room_mention", unread: true })).items).toEqual([]);

  const replyOnly = await sendRoomMessage(db(), replier.id, { clientId: crypto.randomUUID(), text: "Another reply", replyTo: original.message.sequence });
  expect((await listNotifications(ctx, author.id, { kind: "room_reply" })).items).toHaveLength(1);
  await removeRoomMessage(db(), author.id, original.message.sequence, false);
  const anchored = await listRoomMessages(db(), outsider.id, { around: sequence });
  expect(anchored.messages.find(row => row.sequence === sequence)?.replyTo).toEqual({ sequence: original.message.sequence, sender: null, text: null });
  await expect(listRoomMessages(db(), outsider.id, { around: original.message.sequence })).rejects.toMatchObject({ status: 404 });
  await removeRoomMessage(db(), replier.id, replyOnly.message.sequence, false);
  expect((await listNotifications(ctx, author.id, { kind: "room_reply" })).items).toEqual([]);
});

test("revision-checked edits, literal search, and idempotent reactions keep retry semantics", async () => {
  const author = await account("Room search needle"), viewer = await account("Room search viewer");
  await exportTestUserIds();
  expect(await findRoomPeople(db(), viewer.id, "Search Needle")).toMatchObject([{ publicId: author.publicId }]);
  const input = { clientId: crypto.randomUUID(), text: "Original searchable room text" };
  const { message } = await sendRoomMessage(db(), author.id, input);
  await expect(editRoomMessage(db(), viewer.id, message.sequence, { text: "Others cannot edit", revision: 1 })).rejects.toMatchObject({ status: 404 });
  expect(await editRoomMessage(db(), author.id, message.sequence, { text: "Corrected unique 100% phrase", revision: 1 })).toBe(true);
  await expect(editRoomMessage(db(), author.id, message.sequence, { text: "Lost race", revision: 1 })).rejects.toMatchObject({ status: 409 });
  expect(await sendRoomMessage(db(), author.id, input)).toMatchObject({ created: false, message: { text: "Corrected unique 100% phrase", revision: 2 } });
  expect((await listRoomMessages(db(), viewer.id, { q: "ORIGINAL SEARCHABLE ROOM" })).messages).toEqual([]);
  expect(await setRoomReaction(db(), viewer.id, message.sequence, "👍", true)).toBe(true);
  expect(await setRoomReaction(db(), viewer.id, message.sequence, "👍", true)).toBe(false);
  expect((await listRoomMessages(db(), viewer.id, { q: "100%" })).messages).toMatchObject([
    { sequence: message.sequence, revision: 2, reactions: [{ emoji: "👍", count: 1, reactedByMe: true }] },
  ]);
  expect((await listRoomMessages(db(), author.id, { q: "100%" })).messages[0].reactions?.[0].reactedByMe).toBe(false);
  expect(await setRoomReaction(db(), viewer.id, message.sequence, "👍", false)).toBe(true);
  expect((await listRoomMessages(db(), author.id, { q: "100%" })).messages[0].reactions).toEqual([]);
});

test("legacy messages gain revision one and their original retry key survives the first edit", async () => {
  const sender = await account("Legacy room sender");
  await exportTestUserIds();
  const original = { clientId: crypto.randomUUID(), text: "Legacy fixture text" };
  const [legacy] = await db().insert(roomMessages).values({ senderId: sender.id, ...original }).returning();
  expect(legacy.initialRequestHash).toBeNull();
  expect((await listRoomMessages(db(), sender.id, { around: legacy.sequence })).messages.find(item => item.sequence === legacy.sequence)).toMatchObject({
    revision: 1, replyTo: null, mentions: [], reactions: [],
  });
  expect(await editRoomMessage(db(), sender.id, legacy.sequence, { revision: 1, text: "Legacy fixed" })).toBe(true);
  expect(await sendRoomMessage(db(), sender.id, original)).toMatchObject({ created: false, message: { revision: 2, text: "Legacy fixed" } });
});

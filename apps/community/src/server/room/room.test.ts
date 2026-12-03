import { beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { roomMessages, storageJournalProgress, user, userPublicIds } from "../db/schema";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";
import { listRoomMessages, removeRoomMessage, sendRoomMessage } from "./service";

const db = () => testDbHandle().db;
async function account(name: string) {
  const id = crypto.randomUUID();
  await db().insert(user).values({ id, name, email: `${id}@placeholder.invalid` });
  const [reservation] = await db().select().from(userPublicIds).where(eq(userPublicIds.userId, id));
  return { id, publicId: reservation.publicId.toString() };
}
async function exportIdentities() {
  await db().update(storageJournalProgress).set({ exportedSequence: sql`greatest(exported_sequence, (select max(journal_sequence) from user_public_ids))` }).where(eq(storageJournalProgress.id, "global"));
}
beforeAll(resetTestDatabase, 30000);

test("room requires an active member and exposes only the exported public identity", async () => {
  const sender = await account("Sender"), viewer = await account("Viewer");
  const input = { clientId: crypto.randomUUID(), text: " Hello\r\nworld " };
  await expect(sendRoomMessage(db(), sender.id, input)).rejects.toMatchObject({ status: 503 });
  await exportIdentities();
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
  await exportIdentities();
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
  await exportIdentities();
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

import { beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { user, userPublicIds } from "../db/schema";
import type { StorageContext } from "../storage/contracts";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";
import { listChatReports, readChatReport, resolveChatReport } from "./reports";
import {
  acceptChatRequest, blockChatPeer, createChatRequest, getChatOverview, listChatMessages, markChatRead,
  rejectChatRequest, reportChatMessage, sendChatMessage, setChatPreference,
} from "./service";

beforeAll(resetTestDatabase);

async function account(name: string) {
  const { db } = testDbHandle();
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, name, email: `${id}@placeholder.invalid` });
  const [identity] = await db.update(userPublicIds).set({ journalSequence: 0 }).where(eq(userPublicIds.userId, id)).returning();
  return { id, publicId: identity.publicId.toString() };
}

test("direct messages need recipient opt-in and acceptance, and retries do not duplicate messages", async () => {
  const { db } = testDbHandle();
  const [author, recipient, outsider] = await Promise.all([account("Author"), account("Reader"), account("Other")]);
  try {
    const request = { recipientPublicId: recipient.publicId, text: "Could you review this chart?" };
    await setChatPreference(db, author.id, true);
    await expect(createChatRequest(db, author.id, request)).rejects.toMatchObject({ status: 404 });
    await setChatPreference(db, recipient.id, true);

    const thread = await createChatRequest(db, author.id, request);
    expect(thread).toMatchObject({ status: "pending", initiatedByMe: true, requestText: request.text });
    expect((await getChatOverview(db, recipient.id)).threads).toContainEqual(expect.objectContaining({ id: thread.id, unread: true }));
    await markChatRead(db, recipient.id, thread.id, 1);
    expect((await getChatOverview(db, recipient.id)).threads[0]).toMatchObject({ status: "pending", unread: false });
    await expect(acceptChatRequest(db, author.id, thread.id)).rejects.toMatchObject({ status: 404 });
    await expect(listChatMessages(db, outsider.id, thread.id, {})).rejects.toMatchObject({ status: 404 });
    const payload = { clientId: crypto.randomUUID(), text: "Here is an update." };
    await expect(sendChatMessage(db, author.id, thread.id, payload)).rejects.toMatchObject({ status: 409 });

    await acceptChatRequest(db, recipient.id, thread.id);
    const [sent, repeated] = await Promise.all([sendChatMessage(db, author.id, thread.id, payload), sendChatMessage(db, author.id, thread.id, payload)]);
    expect(repeated.message).toEqual(sent.message);
    await expect(sendChatMessage(db, author.id, thread.id, { ...payload, text: "Different body" })).rejects.toMatchObject({ status: 409 });
    const messages = await listChatMessages(db, recipient.id, thread.id, { after: 1 });
    expect(messages).toMatchObject({ messages: [{ sequence: 2, authoredByMe: false, text: payload.text, clientId: null }], hasMore: false });
    await markChatRead(db, recipient.id, thread.id, 2);
    expect((await getChatOverview(db, recipient.id)).threads[0]).toMatchObject({ unread: false });
  } finally {
    for (const account of [author, recipient, outsider]) await db.delete(user).where(eq(user.id, account.id));
  }
});

test("a rejected request remains closed when journal confirmation is unavailable", async () => {
  const { db } = testDbHandle();
  const [author, recipient] = await Promise.all([account("Author"), account("Reader")]);
  const ctx = { db, exportChartJournal: async () => { throw Error("test journal unavailable"); } } as StorageContext;
  try {
    await setChatPreference(db, author.id, true);
    await setChatPreference(db, recipient.id, true);
    const request = { recipientPublicId: recipient.publicId, text: "May I send this chart?" };
    const thread = await createChatRequest(db, author.id, request);
    await expect(rejectChatRequest(ctx, recipient.id, thread.id)).rejects.toMatchObject({ status: 503 });
    expect((await getChatOverview(db, author.id)).threads[0]).toMatchObject({ status: "closed", requestText: null, unread: false });
    await expect(createChatRequest(db, author.id, request)).rejects.toMatchObject({ status: 404 });
    await expect(createChatRequest(db, recipient.id, { ...request, recipientPublicId: author.publicId })).rejects.toMatchObject({ status: 404 });
    await expect(rejectChatRequest(ctx, recipient.id, thread.id)).rejects.toMatchObject({ status: 503 });
  } finally {
    for (const account of [author, recipient]) await db.delete(user).where(eq(user.id, account.id));
  }
});

test("either participant's block hides the thread from both accounts and denies message access", async () => {
  const { db } = testDbHandle();
  const [author, recipient] = await Promise.all([account("Author"), account("Reader")]);
  const ctx = { db, exportChartJournal: async () => { throw Error("test journal unavailable"); } } as StorageContext;
  try {
    await setChatPreference(db, recipient.id, true);
    const thread = await createChatRequest(db, author.id, { recipientPublicId: recipient.publicId, text: "Chart request" });
    await acceptChatRequest(db, recipient.id, thread.id);
    await expect(blockChatPeer(ctx, recipient.id, thread.id)).rejects.toMatchObject({ status: 503 });
    for (const person of [author, recipient]) {
      expect((await getChatOverview(db, person.id)).threads).toEqual([]);
      await expect(listChatMessages(db, person.id, thread.id, {})).rejects.toMatchObject({ status: 404 });
      await expect(sendChatMessage(db, person.id, thread.id, { clientId: crypto.randomUUID(), text: "Still there?" })).rejects.toMatchObject({ status: 404 });
    }
  } finally {
    for (const account of [author, recipient]) await db.delete(user).where(eq(user.id, account.id));
  }
});

test("a report exposes only selected incoming evidence and is removed with the thread", async () => {
  const { db } = testDbHandle();
  const [author, recipient, admin] = await Promise.all([account("Author"), account("Reader"), account("Moderator")]);
  try {
    await setChatPreference(db, recipient.id, true);
    const text = "Selected report fixture";
    const thread = await createChatRequest(db, author.id, { recipientPublicId: recipient.publicId, text });
    const reportInput = { messageSequence: 1, reason: "Spam" };
    await expect(reportChatMessage(db, author.id, thread.id, reportInput)).rejects.toMatchObject({ status: 404 });
    await reportChatMessage(db, recipient.id, thread.id, reportInput);
    const report = (await listChatReports(db, "pending")).find(row => row.reporterPublicId === recipient.publicId)!;
    expect(report).not.toHaveProperty("evidenceText");
    expect(await readChatReport(db, report.id)).toMatchObject({ evidenceText: text, reason: "Spam", reportedPublicId: author.publicId });
    await resolveChatReport(db, admin.id, report.id, "handled");
    expect(await readChatReport(db, report.id)).toMatchObject({ status: "resolved", resolution: "handled" });
    await db.delete(user).where(eq(user.id, author.id));
    await expect(readChatReport(db, report.id)).rejects.toMatchObject({ status: 404 });
  } finally {
    for (const account of [author, recipient, admin]) await db.delete(user).where(eq(user.id, account.id));
  }
});

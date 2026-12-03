import { beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { chatBlocks, chatPreferences, chatRequestCutoffs, user, userPublicIds } from "../db/schema";
import { resetTestDatabase, testDbHandle } from "../testing/test-db";
import { listChatReports, readChatReport, resolveChatReport } from "./reports";
import {
  acceptChatRequest, blockChatPeer, createChatRequest, getChatOverview, listChatMessages, markChatRead,
  rejectChatRequest, reportChatMessage, searchChatRecipients, sendChatMessage,
} from "./service";

beforeAll(resetTestDatabase);

async function account(name: string) {
  const { db } = testDbHandle();
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, name, email: `${id}@placeholder.invalid` });
  const [identity] = await db.update(userPublicIds).set({ journalSequence: 0 }).where(eq(userPublicIds.userId, id)).returning();
  return { id, publicId: identity.publicId.toString() };
}

async function seedChatOptIn(db: Db, actor: string) {
  await db.insert(chatPreferences).values({ userId: actor, enabled: true, requestPolicy: "all" });
}

test("recipient search matches literal display names and exact public IDs only when eligible", async () => {
  const { db } = testDbHandle();
  const prefix = `Fixture${crypto.randomUUID().slice(0, 8)}`;
  const term = `${prefix}%_谱`;
  const people = await Promise.all([
    account(`${term} 自己`), account(term), account(`${term} Prefix`), account(`Substring ${term}`),
    account(`${prefix}xx谱`), account(`${term} Disabled`), account(`${term} Pending`),
    account(`${term} Blocker`), account(`${term} Blocked`), account(`${term} Cutoff`), account(`${term} Unexported`), account("谱"),
  ]);
  const [actor, exact, start, part, wildcard, disabled, pending, blocker, blocked, cutoff, unexported, single] = people;
  try {
    await Promise.all(people.filter(person => person !== disabled).map(person => seedChatOptIn(db, person.id)));
    const requestedAt = new Date();
    await db.update(user).set({ status: "pending_deletion", deletionRequestedAt: requestedAt,
      deletionPurgeAt: new Date(requestedAt.getTime() + 60_000), deletionDeleteContent: true }).where(eq(user.id, pending.id));
    await db.update(userPublicIds).set({ journalSequence: Number.MAX_SAFE_INTEGER }).where(eq(userPublicIds.userId, unexported.id));
    await db.insert(chatBlocks).values([
      { blockerId: blocker.id, blockedId: actor.id, journalSequence: 1 },
      { blockerId: actor.id, blockedId: blocked.id, journalSequence: 1 },
    ]);
    const [userLowId, userHighId] = [actor.id, cutoff.id].sort();
    await db.insert(chatRequestCutoffs).values({ userLowId, userHighId, journalSequence: 1 });

    expect(await searchChatRecipients(db, actor.id, term.toUpperCase())).toEqual([
      { publicId: exact.publicId, name: term },
      { publicId: start.publicId, name: `${term} Prefix` },
      { publicId: part.publicId, name: `Substring ${term}` },
    ]);
    expect(await searchChatRecipients(db, actor.id, exact.publicId)).toEqual([{ publicId: exact.publicId, name: term }]);
    for (const ignored of [actor, disabled, pending, blocker, blocked, cutoff, unexported]) {
      expect(await searchChatRecipients(db, actor.id, ignored.publicId)).toEqual([]);
    }
    expect(await searchChatRecipients(db, actor.id, wildcard.publicId)).toEqual([{ publicId: wildcard.publicId, name: `${prefix}xx谱` }]);
    expect(await searchChatRecipients(db, actor.id, "谱")).toEqual([{ publicId: single.publicId, name: "谱" }]);
    await expect(searchChatRecipients(db, pending.id, term)).rejects.toMatchObject({ status: 403 });
  } finally {
    for (const person of people) await db.delete(user).where(eq(user.id, person.id));
  }
});

test("direct messages need recipient opt-in and acceptance, and retries do not duplicate messages", async () => {
  const { db } = testDbHandle();
  const [author, recipient, outsider] = await Promise.all([account("Author"), account("Reader"), account("Other")]);
  try {
    const request = { recipientPublicId: recipient.publicId, text: "Could you review this chart?" };
    await seedChatOptIn(db, author.id);
    await expect(createChatRequest(db, author.id, request)).rejects.toMatchObject({ status: 404 });
    await seedChatOptIn(db, recipient.id);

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
  const ctx = { db, boss: async () => { throw Error("test journal unavailable"); } };
  try {
    await seedChatOptIn(db, author.id);
    await seedChatOptIn(db, recipient.id);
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
  const ctx = { db, boss: async () => { throw Error("test journal unavailable"); } };
  try {
    await seedChatOptIn(db, recipient.id);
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
    await seedChatOptIn(db, recipient.id);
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

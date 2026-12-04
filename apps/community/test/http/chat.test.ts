import { afterAll, beforeAll, expect, test } from "bun:test";
import { makeSignature } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { WebSocket } from "ws";

import { shortId } from "../../src/server/auth/short-id";
import { chatPreferences, discussionMessages, discussionRequests, session, user, userPublicIds } from "../../src/server/db/schema";
import { testDbHandle } from "../../src/server/testing/test-db";
import { exportTestUserIds } from "../../src/server/testing/user-public-ids";
import { CHAT_LIVE_PATH, type ChatThread } from "../../src/shared/chat";
import type { DiscussionMessage, ForumTopic, ForumTopicsPage } from "../../src/shared/discussions";
import { ROOM_LIVE_PATH, type RoomMessage } from "../../src/shared/room";
import { HTTP_TEST_AUTH_SECRET, type RunningServer, startBuiltServer } from "./server";

const chatPath = "/api/v1/me/chat";
const profilePath = "/api/v1/me/profile";
const chromeOnWindows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";
const firefoxOnLinux = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
let server: RunningServer;
const sockets = new Set<WebSocket>();

beforeAll(async () => {
  server = await startBuiltServer();
}, 60_000);

afterAll(async () => {
  for (const socket of sockets) socket.terminate();
  await server?.stop();
});

async function seedAccount(name: string) {
  const { db } = testDbHandle();
  const id = shortId();
  const token = crypto.randomUUID();
  await db.insert(user).values({ id, name, email: `${id}@placeholder.invalid` });
  await db.insert(session).values({ token, userId: id, expiresAt: new Date(Date.now() + 30 * 86400000) });
  const [publicId] = await db.select({ value: userPublicIds.publicId }).from(userPublicIds)
    .where(eq(userPublicIds.userId, id));
  const signed = await makeSignature(token, HTTP_TEST_AUTH_SECRET);
  return { id, publicId: publicId.value.toString(), cookie: `adxc.session_token=${encodeURIComponent(`${token}.${signed}`)}` };
}

type Account = Awaited<ReturnType<typeof seedAccount>>;

function accountRequest(account: Account, path: string, method = "GET", body?: unknown, options: Record<string, string> = {}) {
  const headers = new Headers({ cookie: account.cookie, "x-astrodx-actor": account.id, origin: server.origin, ...options });
  if (method !== "GET") headers.set("content-type", "application/json");
  return fetch(server.url(path), { headers, method, body: body === undefined ? undefined : JSON.stringify(body) });
}

function chatRequest(account: Account, path: string, method = "GET", body?: unknown, options?: Record<string, string>) {
  return accountRequest(account, `${chatPath}${path}`, method, body, options);
}

async function enableChatRequests(account: Account) {
  // The built-server fixture has no journal worker. Confirm the committed opt-in using the real exporter.
  const enabling = chatRequest(account, "/preferences", "PUT", { enabled: true });
  const { db } = testDbHandle();
  for (let attempt = 0; attempt < 100; attempt++) {
    const [preference] = await db.select().from(chatPreferences).where(eq(chatPreferences.userId, account.id));
    if (preference?.requestPolicy === "all") {
      await exportTestUserIds();
      expect((await enabling).status).toBe(204);
      return;
    }
    await Bun.sleep(25);
  }
  throw new Error("Chat preference was not committed");
}

async function publishDiscussion<T>(account: Account, path: string, input: { idempotencyKey: string; [key: string]: unknown }, userAgent: string): Promise<T> {
  const pending = accountRequest(account, path, "POST", input, { "user-agent": userAgent });
  const { db } = testDbHandle();
  for (let attempt = 0; attempt < 100; attempt++) {
    const [saved] = await db.select({ id: discussionRequests.id }).from(discussionRequests).where(and(
      eq(discussionRequests.userId, account.id), eq(discussionRequests.key, input.idempotencyKey),
    ));
    if (saved) {
      await exportTestUserIds();
      break;
    }
    await Bun.sleep(25);
  }
  const response = await pending;
  expect(response.status).toBe(201);
  return response.json();
}

function connect(cookie?: string, origin = server.origin, path: string = CHAT_LIVE_PATH): Promise<WebSocket> {
  const socket = new WebSocket(server.url(path).replace(/^http:/, "ws:"), {
    origin,
    headers: cookie ? { cookie } : undefined,
    handshakeTimeout: 5000,
  });
  sockets.add(socket);
  socket.once("close", () => sockets.delete(socket));
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

function nextChange(socket: WebSocket): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("Timed out waiting for the next chat notification"));
    }, 5000);
    function onMessage(data: Buffer) {
      const frame = JSON.parse(data.toString());
      if (frame.type === "heartbeat" || frame.type === "room.heartbeat") return;
      clearTimeout(timer);
      socket.off("message", onMessage);
      resolve(frame);
    }
    socket.on("message", onMessage);
  });
}

async function expectChange(clients: WebSocket[], operation: () => Promise<Response>, status: number) {
  const changes = Promise.all(clients.map(nextChange));
  const [frames, response] = await Promise.all([
    changes,
    operation().then(result => {
      expect(result.status).toBe(status);
      return result;
    }),
  ]);
  for (const frame of frames) expect(frame).toEqual({ type: "changed" });
  return response;
}

test("构建产物只接受同源已登录的 WS，并在双向收发和断线后补齐私聊", async () => {
  const sender = await seedAccount("Chart player");
  const recipient = await seedAccount("譜面作者");
  await exportTestUserIds();

  await expect(connect()).rejects.toThrow("Unexpected server response: 401");
  await expect(connect(sender.cookie, "https://other.example.test")).rejects.toThrow("Unexpected server response: 403");
  await enableChatRequests(recipient);
  const a = await connect(sender.cookie);
  const b = await connect(recipient.cookie);

  const request = await expectChange([a, b], () => chatRequest(sender, "/requests", "POST", {
    recipientPublicId: recipient.publicId, text: "譜面についてお聞きしたいです",
  }), 201);
  const { thread } = await request.json();
  const threadPath = `/threads/${thread.id}`;
  const messagesPath = `${threadPath}/messages`;

  await expectChange([a, b], () => chatRequest(recipient, `${threadPath}/accept`, "POST"), 204);
  await expectChange([a, b], () => chatRequest(sender, messagesPath, "POST", {
    clientId: crypto.randomUUID(), text: "Hello from A",
  }), 201);
  const first = await chatRequest(recipient, `${messagesPath}?after=1`);
  expect(first.headers.get("cache-control")).toBe("private, no-store");
  expect(await first.json()).toEqual({ hasMore: false, messages: [
    expect.objectContaining({ sequence: 2, authoredByMe: false, text: "Hello from A", clientId: null }),
  ] });

  await expectChange([a, b], () => chatRequest(recipient, messagesPath, "POST", {
    clientId: crypto.randomUUID(), text: "收到了",
  }), 201);
  const reply = await chatRequest(sender, `${messagesPath}?after=2`);
  expect(await reply.json()).toEqual({ hasMore: false, messages: [
    expect.objectContaining({ sequence: 3, authoredByMe: false, text: "收到了" }),
  ] });

  await new Promise<void>(resolve => {
    b.once("close", () => resolve());
    b.terminate();
  });
  await expectChange([a], () => chatRequest(sender, messagesPath, "POST", {
    clientId: crypto.randomUUID(), text: "离线期间发出的消息",
  }), 201);
  const reconnected = await connect(recipient.cookie);
  const backfill = await chatRequest(recipient, `${messagesPath}?after=3`);
  expect(await backfill.json()).toEqual({ hasMore: false, messages: [
    expect.objectContaining({ sequence: 4, authoredByMe: false, text: "离线期间发出的消息" }),
  ] });
  await expectChange([a, reconnected], () => chatRequest(sender, messagesPath, "POST", {
    clientId: crypto.randomUUID(), text: "重连后的消息",
  }), 201);
});

test("private chat captures each send once and filters the observation for authorized viewers", async () => {
  const sender = await seedAccount("Private observer");
  const recipient = await seedAccount("Private recipient");
  const outsider = await seedAccount("Unrelated account");
  await exportTestUserIds();
  await enableChatRequests(recipient);

  const enable = await accountRequest(sender, profilePath, "PATCH", { liveProfile: { os: true, browser: true } });
  expect(enable.status).toBe(200);

  const initial = { recipientPublicId: recipient.publicId, text: "A private reason to start this conversation" };
  const response = await chatRequest(sender, "/requests", "POST", initial, { "user-agent": chromeOnWindows });
  expect(response.status).toBe(201);
  const { thread } = await response.json();
  const initialObservation = {
    countryCode: null, region: null, city: null, os: "Windows", browser: "Chrome", observedAt: expect.any(String),
  };
  expect(thread).toMatchObject({ status: "pending", requestObservation: initialObservation });
  const threadsPath = `/threads/${thread.id}`;
  const messagesPath = `${threadsPath}/messages`;
  const pendingRetry = await chatRequest(sender, "/requests", "POST", initial, { "user-agent": firefoxOnLinux });
  expect(pendingRetry.status).toBe(201);
  expect((await pendingRetry.json()).thread.requestObservation).toEqual(thread.requestObservation);

  const inbox = await chatRequest(recipient, "");
  expect(inbox.headers.get("cache-control")).toBe("private, no-store");
  const { threads } = await inbox.json() as { threads: ChatThread[] };
  expect(threads.find(item => item.id === thread.id)?.requestObservation).toEqual(thread.requestObservation);
  const unrelated = await chatRequest(outsider, "");
  expect(unrelated.status).toBe(200);
  const outsiderInbox = await unrelated.text();
  expect(outsiderInbox).not.toContain(thread.id);
  expect(outsiderInbox).not.toContain("requestObservation");
  expect((await chatRequest(recipient, messagesPath)).status).toBe(404);
  expect((await chatRequest(outsider, messagesPath)).status).toBe(404);
  expect((await fetch(server.url(`${chatPath}${messagesPath}`))).status).toBe(401);
  expect(await (await fetch(server.url(`/api/v1/users/${sender.publicId}/observation`))).json()).toEqual({ observation: null });

  expect((await chatRequest(recipient, `${threadsPath}/accept`, "POST")).status).toBe(204);
  const accepted = await (await chatRequest(recipient, messagesPath)).json();
  expect(accepted.messages).toMatchObject([{ sequence: 1, profileObservation: thread.requestObservation }]);
  expect((await chatRequest(outsider, messagesPath)).status).toBe(404);

  const payload = { clientId: crypto.randomUUID(), text: "Message with a send-time observation" };
  const sent = await chatRequest(sender, messagesPath, "POST", payload, { "user-agent": chromeOnWindows });
  expect(sent.status).toBe(201);
  const { message } = await sent.json();
  expect(message.profileObservation).toEqual(initialObservation);
  const duplicate = await chatRequest(sender, messagesPath, "POST", payload, { "user-agent": firefoxOnLinux });
  expect(duplicate.status).toBe(200);
  expect((await duplicate.json()).message).toEqual(message);

  const revoke = await accountRequest(sender, profilePath, "PATCH", { liveProfile: { browser: false } });
  expect(revoke.status).toBe(200);
  const remaining = { ...initialObservation, browser: null };
  expect((await (await chatRequest(recipient, messagesPath)).json()).messages).toMatchObject([
    { sequence: 1, profileObservation: { ...remaining, observedAt: thread.requestObservation.observedAt } },
    { sequence: 2, profileObservation: { ...remaining, observedAt: message.profileObservation.observedAt } },
  ]);
  expect((await chatRequest(outsider, messagesPath)).status).toBe(404);
});

test("聊天室通过独立的同源 WebSocket 通知在线成员，只有发送者和管理员能移除", async () => {
  const sender = await seedAccount("Room sender"), viewer = await seedAccount("Room viewer");
  await exportTestUserIds();
  const roomPath = "/api/v1/room/messages";
  const request = (account: typeof sender, method = "GET", suffix = "", payload?: unknown, actor = account.id) => fetch(server.url(roomPath + suffix), {
    method,
    headers: { cookie: account.cookie, origin: server.origin, "x-astrodx-actor": actor, ...(method !== "GET" ? { "content-type": "application/json" } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  expect((await fetch(server.url(roomPath))).status).toBe(401);
  expect((await request(viewer, "GET", "", undefined, sender.id)).status).toBe(403);
  await expect(connect(undefined, server.origin, ROOM_LIVE_PATH)).rejects.toThrow("Unexpected server response: 401");
  await expect(connect(sender.cookie, "https://other.example.test", ROOM_LIVE_PATH)).rejects.toThrow("Unexpected server response: 403");

  const room = await connect(viewer.cookie, server.origin, ROOM_LIVE_PATH);
  const privateChat = await connect(viewer.cookie);
  const privateFrames: unknown[] = [];
  privateChat.on("message", data => {
    const frame = JSON.parse(String(data));
    if (frame.type !== "heartbeat") privateFrames.push(frame);
  });
  const first = nextChange(room);
  const sent = await request(sender, "POST", "", { clientId: crypto.randomUUID(), text: "Room-only notification" });
  expect(sent.status).toBe(201);
  const { message } = await sent.json();
  expect(await first).toEqual({ type: "room.changed" });
  const history = await request(viewer);
  expect(history.headers.get("cache-control")).toBe("private, no-store");
  expect(await history.json()).toMatchObject({ messages: [expect.objectContaining({
    sequence: message.sequence, sender: { publicId: sender.publicId, name: "Room sender", image: null }, authoredByMe: false, text: "Room-only notification",
  })] });

  expect((await request(viewer, "DELETE", `/${message.sequence}`)).status).toBe(404);
  const removed = nextChange(room);
  expect((await request(sender, "DELETE", `/${message.sequence}`)).status).toBe(204);
  expect(await removed).toEqual({ type: "room.changed" });
  expect(await (await request(viewer)).json()).toEqual({ messages: [], nextBefore: null });
  expect(privateFrames).toEqual([]);
});


test("room metadata stays on the original send and honors later revocation", async () => {
  const sender = await seedAccount("Room observer");
  const reader = await seedAccount("Room observer reader");
  await exportTestUserIds();
  expect((await accountRequest(sender, profilePath, "PATCH", { liveProfile: { os: true, browser: true } })).status).toBe(200);
  const path = "/api/v1/room/messages";
  const payload = { clientId: crypto.randomUUID(), text: "A room observation" };
  const sent = await accountRequest(sender, path, "POST", payload, { "user-agent": chromeOnWindows });
  expect(sent.status).toBe(201);
  const { message } = await sent.json();
  const observation = { countryCode: null, region: null, city: null, os: "Windows", browser: "Chrome", observedAt: expect.any(String) };
  try {
    expect(message.profileObservation).toEqual(observation);
    const duplicate = await accountRequest(sender, path, "POST", payload, { "user-agent": firefoxOnLinux });
    expect(duplicate.status).toBe(200);
    expect((await duplicate.json()).message.profileObservation).toEqual(message.profileObservation);

    expect((await accountRequest(sender, profilePath, "PATCH", { liveProfile: { os: false } })).status).toBe(200);
    const history = await accountRequest(reader, path);
    expect(history.headers.get("cache-control")).toBe("private, no-store");
    const { messages } = await history.json() as { messages: RoomMessage[] };
    expect(messages.find(item => item.sequence === message.sequence)?.profileObservation).toEqual({ ...message.profileObservation, os: null });
  } finally {
    expect((await accountRequest(sender, `${path}/${message.sequence}`, "DELETE")).status).toBe(204);
  }
});

test("forum topics and replies display their own public send-time metadata", async () => {
  const owner = await seedAccount("Forum topic observer");
  const replier = await seedAccount("Forum reply observer");
  const optedOut = await seedAccount("Forum reply without observation");
  await exportTestUserIds();
  for (const member of [owner, replier]) {
    expect((await accountRequest(member, profilePath, "PATCH", { liveProfile: { os: true, browser: true } })).status).toBe(200);
  }

  const topics = "/api/v1/discussions/topics";
  const draft = { idempotencyKey: crypto.randomUUID(), boardId: "general", title: `Forum observation ${crypto.randomUUID()}`, body: "Original topic", chartIds: [] };
  const topic = await publishDiscussion<ForumTopic>(owner, topics, draft, chromeOnWindows);
  expect(topic.profileObservation).toMatchObject({ os: "Windows", browser: "Chrome", observedAt: expect.any(String) });

  const replies = `${topics}/${topic.publicId}/replies`;
  const replyDraft = { idempotencyKey: crypto.randomUUID(), body: "Original reply" };
  const reply = await publishDiscussion<DiscussionMessage>(replier, replies, replyDraft, firefoxOnLinux);
  expect(reply.profileObservation).toMatchObject({ os: "Linux", browser: "Firefox", observedAt: expect.any(String) });
  const optOutDraft = { idempotencyKey: crypto.randomUUID(), body: "Reply with device sharing off" };
  const privateReply = await publishDiscussion<DiscussionMessage>(optedOut, replies, optOutDraft, chromeOnWindows);
  expect(privateReply).not.toHaveProperty("profileObservation");

  const duplicate = await accountRequest(replier, replies, "POST", replyDraft, { "user-agent": chromeOnWindows });
  expect(duplicate.status).toBe(201);
  expect(await duplicate.json()).toMatchObject({ id: reply.id, profileObservation: reply.profileObservation });

  const listed = await fetch(server.url(`${topics}?q=${encodeURIComponent(draft.title)}`));
  expect(listed.status).toBe(200);
  expect(listed.headers.get("cache-control")).toBe("private, no-store");
  const list = await listed.json() as ForumTopicsPage;
  expect(list.items.find(item => item.id === topic.id)?.profileObservation).toEqual(topic.profileObservation);

  const opened = await fetch(server.url(`${topics}/${topic.publicId}`));
  expect(opened.status).toBe(200);
  const detail = await opened.json() as { topic: ForumTopic; replies: { items: DiscussionMessage[] } };
  expect(detail.topic.profileObservation).toEqual(topic.profileObservation);
  expect(detail.replies.items).toMatchObject([
    { id: reply.id, profileObservation: reply.profileObservation }, { id: privateReply.id },
  ]);
  expect(detail.replies.items[1]).not.toHaveProperty("profileObservation");
});

test("lobby mentions reach the inbox and a reconnect can open the anchored reply", async () => {
  const author = await seedAccount("Lobby anchor author");
  const peer = await seedAccount("Lobby anchor peer");
  const outsider = await seedAccount("Lobby anchor outsider");
  await exportTestUserIds();
  const roomPath = "/api/v1/room/messages";
  const inbox = "/api/v1/discussions/notifications";
  const socket = await connect(author.cookie, server.origin, ROOM_LIVE_PATH);
  const firstChange = nextChange(socket);
  const original = await accountRequest(author, roomPath, "POST", { clientId: crypto.randomUUID(), text: "First anchor" });
  expect(original.status).toBe(201);
  const { message: first } = await original.json() as { message: RoomMessage };
  expect(await firstChange).toEqual({ type: "room.changed" });
  socket.terminate();

  const people = await accountRequest(peer, "/api/v1/room/people?q=Lobby%20anchor%20author");
  expect(people.status).toBe(200);
  expect(await people.json()).toMatchObject({ people: [{ publicId: author.publicId, name: "Lobby anchor author" }] });
  const reply = await accountRequest(peer, roomPath, "POST", { clientId: crypto.randomUUID(), text: "Offline mentioned reply",
    replyTo: first.sequence, mentions: [author.publicId] });
  expect(reply.status).toBe(201);
  const { message } = await reply.json() as { message: RoomMessage };
  expect(message.format).toBe("markdown");
  const reconnect = await connect(author.cookie, server.origin, ROOM_LIVE_PATH);
  try {
    const notices = await accountRequest(author, `${inbox}?kind=room_mention`);
    expect(notices.status).toBe(200);
    expect(await notices.json()).toMatchObject({ unreadCount: 1, items: [{ kind: "room_mention", available: true,
      href: `/room?at=${message.sequence}#room-message-${message.sequence}` }] });
    const untouched = await accountRequest(outsider, `${inbox}?kind=room_mention`);
    expect(await untouched.json()).toMatchObject({ items: [], unreadCount: 0 });
    const surrounding = await accountRequest(author, `${roomPath}?around=${message.sequence}`);
    expect(await surrounding.json()).toMatchObject({ messages: [
      { sequence: first.sequence },
      { sequence: message.sequence, text: "Offline mentioned reply", replyTo: { sequence: first.sequence, text: "First anchor" } },
    ] });
    const changed = nextChange(reconnect);
    const react = await accountRequest(author, `${roomPath}/${message.sequence}/reaction`, "PUT", { emoji: "🎉", active: true });
    expect(react.status).toBe(204);
    expect(await changed).toEqual({ type: "room.changed" });
    const history = await accountRequest(author, `${roomPath}?q=Offline%20mentioned`);
    expect(await history.json()).toMatchObject({ messages: [{ sequence: message.sequence, reactions: [
      { emoji: "🎉", count: 1, reactedByMe: true },
    ] }] });
    expect((await accountRequest(peer, `${roomPath}/${message.sequence}`, "PATCH", { revision: 1, text: "Edited reply" })).status).toBe(204);
  } finally {
    reconnect.terminate();
    await accountRequest(peer, `${roomPath}/${message.sequence}`, "DELETE");
    await accountRequest(author, `${roomPath}/${first.sequence}`, "DELETE");
  }
});

test("forum accepts rich editor Markdown while retaining legacy topic and reply formats", async () => {
  const author = await seedAccount("Forum format author");
  const legacyAuthor = await seedAccount("Legacy format author");
  // Topic and reply creation share a per-author cooldown.
  const legacyPeer = await seedAccount("Legacy format peer");
  const peer = await seedAccount("Forum format peer");
  await exportTestUserIds();
  const topics = "/api/v1/discussions/topics";
  const legacy = await publishDiscussion<ForumTopic>(legacyAuthor, topics, {
    idempotencyKey: crypto.randomUUID(), boardId: "general", title: "Legacy format",
    body: "# Legacy heading\n\n**kept literal**", chartIds: [],
  }, firefoxOnLinux);
  const topic = await publishDiscussion<ForumTopic>(author, topics, {
    idempotencyKey: crypto.randomUUID(), boardId: "general", title: "Rich forum post",
    body: "## Rich heading\n\n**strong text**", chartIds: [], format: "markdown",
  }, firefoxOnLinux);
  const posts = `${topics}/${topic.publicId}`;
  const oldReply = await publishDiscussion<DiscussionMessage>(legacyPeer, `${posts}/replies`, {
    idempotencyKey: crypto.randomUUID(), body: "**plain reply**",
  }, firefoxOnLinux);
  const reply = await publishDiscussion<DiscussionMessage>(peer, `${posts}/replies`, {
    idempotencyKey: crypto.randomUUID(), body: "A ~~formatted~~ reply", format: "markdown",
  }, firefoxOnLinux);
  expect(legacy.format).toBe("limited_markdown");
  expect(oldReply.format).toBe("plain");
  expect(topic.format).toBe("markdown");
  expect(reply.format).toBe("markdown");

  const edit = accountRequest(peer, `/api/v1/discussions/messages/${reply.id}`, "PATCH", {
    expectedRevision: reply.revision, body: "Edited with **bold**", format: "markdown",
  });
  for (let i = 0; i < 80; i++) {
    const [row] = await testDbHandle().db.select({ revision: discussionMessages.revision }).from(discussionMessages).where(eq(discussionMessages.id, reply.id));
    if (row.revision > reply.revision) {
      await exportTestUserIds();
      break;
    }
    await Bun.sleep(25);
  }
  const saved = await edit;
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({ body: "Edited with **bold**", format: "markdown", revision: reply.revision + 1 });
  const detail = await accountRequest(author, posts);
  expect(await detail.json()).toMatchObject({ topic: { format: "markdown" }, replies: { items: [
    { id: oldReply.id, format: "plain" }, { id: reply.id, format: "markdown" },
  ] } });
});

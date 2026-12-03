import { afterAll, beforeAll, expect, test } from "bun:test";
import { makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { WebSocket } from "ws";

import { shortId } from "../../src/server/auth/short-id";
import { chatPreferences, session, user, userPublicIds } from "../../src/server/db/schema";
import { testDbHandle } from "../../src/server/testing/test-db";
import { exportTestUserIds } from "../../src/server/testing/user-public-ids";
import { CHAT_LIVE_PATH } from "../../src/shared/chat";
import { ROOM_LIVE_PATH } from "../../src/shared/room";
import { HTTP_TEST_AUTH_SECRET, type RunningServer, startBuiltServer } from "./server";

const chatPath = "/api/v1/me/chat";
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

function chatRequest(account: Awaited<ReturnType<typeof seedAccount>>, path: string, method = "GET", body?: unknown) {
  const headers = new Headers({ cookie: account.cookie, "x-astrodx-actor": account.id, origin: server.origin });
  if (method !== "GET") headers.set("content-type", "application/json");
  return fetch(server.url(`${chatPath}${path}`), { headers, method, body: body === undefined ? undefined : JSON.stringify(body) });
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
  const enabling = chatRequest(recipient, "/preferences", "PUT", { enabled: true });
  // The built-server fixture has no journal worker. Confirm the committed opt-in using the real exporter.
  const { db } = testDbHandle();
  let recorded = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    const [preference] = await db.select().from(chatPreferences).where(eq(chatPreferences.userId, recipient.id));
    if (preference?.requestPolicy === "all") { recorded = true; break; }
    await Bun.sleep(25);
  }
  expect(recorded).toBe(true);
  await exportTestUserIds();
  expect((await enabling).status).toBe(204);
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

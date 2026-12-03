import { afterEach, expect, test } from "bun:test";
import { createRoomRealtime } from "./realtime";

const rooms: ReturnType<typeof createRoomRealtime>[] = [];
afterEach(() => { for (const room of rooms.splice(0)) room.stop(); });

test("room invalidation checks the session once per batch and broadcasts no account or message data", async () => {
  let checked = 0;
  const room = createRoomRealtime(async sessionIds => {
    checked++;
    expect(sessionIds).toEqual(["session", "other-session"]);
    return new Map([
      ["session", { accountId: "user", active: true }],
      ["other-session", { accountId: "other", active: false }],
    ]);
  });
  rooms.push(room);
  const events: string[] = [], closes: number[] = [];
  const transport = { send: (frame: string) => { events.push(frame); }, close: (code: number) => { closes.push(code); }, ping: () => true };
  room.connect({ accountId: "user", sessionId: "session" }, transport);
  room.connect({ accountId: "user", sessionId: "session" }, transport);
  room.connect({ accountId: "other", sessionId: "other-session" }, transport);
  room.changed();
  room.changed();
  await Bun.sleep(250);
  expect(checked).toBe(1);
  expect(events.map(frame => JSON.parse(frame))).toEqual([{ type: "room.changed" }, { type: "room.changed" }]);
  expect(closes).toEqual([4403]);
});

test("connections are bounded and heartbeat closes a revoked or unresponsive connection", async () => {
  const room = createRoomRealtime(async () => new Map([["good", { accountId: "one", active: true }]]), 1, 2);
  rooms.push(room);
  const closes: number[] = [];
  const connect = (accountId: string, sessionId: string, ping: () => boolean) => {
    return room.connect({ accountId, sessionId }, { close: code => { closes.push(code); }, ping, send() {} });
  };
  connect("one", "good", () => false);
  connect("one", "good", () => true);
  connect("two", "expired", () => true);
  connect("three", "extra", () => true);
  room.heartbeat();
  await Bun.sleep(250);
  expect(closes).toEqual([1013, 1013, 1001, 4401]);
});

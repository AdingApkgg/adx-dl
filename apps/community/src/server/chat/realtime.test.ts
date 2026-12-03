import { expect, test } from "bun:test";
import { createChatRealtime } from "./realtime";

test("fans out generic changes only to current sockets for the selected account", async () => {
  const realtime = createChatRealtime();
  const aliceTab: string[] = [];
  const aliceOtherTab: string[] = [];
  const bobTab: string[] = [];
  const closes: number[] = [];
  const connection = (messages: string[], verify = async () => true) => ({
    send: (message: string) => { messages.push(message); },
    close: (code: number) => { closes.push(code); },
    verify,
  });
  const unsubscribe = realtime.connect("Alice", connection(aliceTab));
  let current = true;
  realtime.connect("Alice", connection(aliceOtherTab, async () => current));
  realtime.connect("Bob", connection(bobTab));
  await realtime.changed("Alice", "Alice");
  expect(aliceTab).toEqual(['{"type":"changed"}']);
  expect(aliceOtherTab).toEqual(aliceTab);
  expect(bobTab).toEqual([]);

  current = false;
  unsubscribe();
  await realtime.changed("Alice");
  expect(closes).toEqual([4401]);
  expect(aliceTab).toHaveLength(1);
  expect(aliceOtherTab).toHaveLength(1);
});

test("limits sockets per user and closes owned sockets at shutdown", () => {
  const realtime = createChatRealtime(1);
  const codes: number[] = [];
  const connection = { send() {}, close: (code: number) => { codes.push(code); }, verify: async () => true };
  realtime.connect("Alice", connection);
  realtime.connect("Alice", connection);
  expect(codes).toEqual([1013]);
  realtime.stop();
  expect(codes).toEqual([1013, 1001]);
});

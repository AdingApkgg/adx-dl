import { afterEach, describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.edge";
import { capturePlaySetRound, commitPlaySet, readPlaySet, recordPlaySetResult, usePlaySet } from "./play-set-session";
import { type PlaySetItem, playSetSummary } from "./play-set";

const first = { chartId: "1", versionId: "12345678-1234-4123-8123-123456789abc", title: "First", difficulty: 4 } satisfies PlaySetItem;
const second = { ...first, chartId: "2", title: "Second" };
const priorWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
afterEach(() => {
  if (priorWindow) Object.defineProperty(globalThis, "window", priorWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

function setStore(blockWrites = false) {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { sessionStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { if (blockWrites) throw new Error("QuotaExceededError"); data.set(key, value); },
  } } });
  return data;
}

function prepareAccount(actorId: string | null) {
  expect(commitPlaySet(actorId, { type: "add", item: first }).status).toBe("saved");
  expect(commitPlaySet(actorId, { type: "add", item: second }).status).toBe("saved");
  expect(commitPlaySet(actorId, { type: "start", id: "test-challenge", mode: "total" }).status).toBe("saved");
  expect(commitPlaySet(actorId, { type: "arm", id: "test-challenge", index: 0 }).status).toBe("saved");
}

function SnapshotProbe() { return usePlaySet("account-1").status; }

describe("play set session partition", () => {
  test("renders an SSR loading snapshot even if browser storage is present", () => {
    setStore();
    prepareAccount("account-1");
    expect(renderToStaticMarkup(createElement(SnapshotProbe))).toBe("loading");
  });

  test("reopens the same tab's draft and binds tickets to the viewer even when challenge IDs coincide", () => {
    setStore();
    prepareAccount(null);
    prepareAccount("account-1");
    const ticket = capturePlaySetRound("account-1", first, "full-manual");
    expect(ticket).not.toBeNull();
    expect(capturePlaySetRound("account-1", first, "autoplay")).toBeNull();
    const result = { interrupted: false, record: { ...first, id: "run", achievement: 95, clear: "CLEAR" as const } };
    expect(recordPlaySetResult(null, ticket, result)).toBe(false);
    expect(recordPlaySetResult("account-1", ticket, result)).toBe(true);
    expect(recordPlaySetResult("account-1", ticket, result)).toBe(false);
    expect(playSetSummary(readPlaySet("account-1")?.state ?? { queue: [], challenge: null }).total).toBe(95);
    expect(readPlaySet(null)?.state.challenge?.rounds).toEqual([]);
    expect(readPlaySet("account-2")?.state.queue).toEqual([]);
  });

  test("fails closed if storage is blocked; corrupted drafts can be rebuilt", () => {
    setStore(true);
    expect(commitPlaySet(null, { type: "add", item: first }).status).toBe("unavailable");
    expect(capturePlaySetRound(null, first, "full-manual")).toBeNull();
    const data = setStore();
    prepareAccount(null);
    for (const key of data.keys()) data.set(key, "{broken");
    expect(readPlaySet(null)).toMatchObject({ corrupted: true, state: { queue: [], challenge: null } });
    expect(commitPlaySet(null, { type: "add", item: first }).status).toBe("saved");
    expect(readPlaySet(null)).toEqual({ corrupted: false, state: { queue: [first], challenge: null } });
  });
});

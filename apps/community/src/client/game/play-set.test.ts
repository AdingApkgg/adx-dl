import { describe, expect, test } from "bun:test";
import {
  decodePlaySet, emptyPlaySet, MAX_PLAY_SET_ITEMS, playSetHref, playSetSummary, reducePlaySet,
  roundTicket, type PlaySetItem, type PlaySetResult, type PlaySetState,
} from "./play-set";

const versionId = "12345678-1234-4123-8123-123456789abc";
const song = (id: number): PlaySetItem => ({ chartId: String(id), versionId, difficulty: 4, title: `Song ${id}` });
const result = (item: PlaySetItem, id = "result", achievement = 100, clear: PlaySetResult["record"]["clear"] = "CLEAR"): PlaySetResult => ({
  record: { ...item, id, achievement, clear }, interrupted: false,
});

function start(mode: "total" | "dan" = "total", queue = [song(1), { ...song(1), difficulty: 5 }] satisfies PlaySetItem[]) {
  const draft = queue.reduce((state, item) => reducePlaySet(state, { type: "add", item }), emptyPlaySet());
  return reducePlaySet(draft, { type: "start", id: "challenge-1", mode });
}
const arm = (state: PlaySetState) => reducePlaySet(state, { type: "arm", id: state.challenge?.id ?? "", index: state.challenge?.rounds.length ?? -1 });
const complete = (state: PlaySetState, value: PlaySetResult) => reducePlaySet(state, {
  type: "result", ticket: roundTicket(state, value.record, "full-manual"), result: value,
});

describe("public play set", () => {
  test("only queues distinct valid public chart/version/difficulty scopes; editing and clearing cannot touch an active queue", () => {
    const invalid = [
      { ...song(1), chartId: "../private" }, { ...song(1), chartId: "01" },
      { ...song(1), chartId: "9223372036854775808" }, { ...song(1), versionId: "legacy" },
      { ...song(1), title: "x".repeat(513) }, { ...song(1), difficulty: 8 },
    ];
    const empty = emptyPlaySet();
    for (const item of invalid) expect(reducePlaySet(empty, { type: "add", item })).toBe(empty);
    const one = reducePlaySet(empty, { type: "add", item: song(1) });
    expect(reducePlaySet(one, { type: "start", mode: "total", id: "small" })).toBe(one);
    expect(reducePlaySet(one, { type: "add", item: { ...song(1), title: "New title" } })).toBe(one);
    const full = Array.from({ length: MAX_PLAY_SET_ITEMS + 2 }, (_, i) => song(i + 1))
      .reduce((state, item) => reducePlaySet(state, { type: "add", item }), empty);
    expect(full.queue).toHaveLength(MAX_PLAY_SET_ITEMS);
    const reordered = reducePlaySet(full, { type: "move", index: 1, by: -1 });
    expect(reordered.queue.slice(0, 2)).toEqual([song(2), song(1)]);
    expect(reducePlaySet(reordered, { type: "remove", index: 0 }).queue[0]).toEqual(song(1));
    const started = start();
    expect(reducePlaySet(started, { type: "clear" })).toBe(started);
    expect(reducePlaySet(started, { type: "add", item: song(3) })).toBe(started);
    expect(reducePlaySet(started, { type: "remove", index: 0 })).toBe(started);
    expect(reducePlaySet(started, { type: "move", index: 1, by: -1 })).toBe(started);
    const cancelled = reducePlaySet(started, { type: "cancel" });
    expect(cancelled).toEqual({ queue: started.queue, challenge: null });
    expect(reducePlaySet(cancelled, { type: "clear" })).toEqual(empty);
  });

  test("requires explicit open of each round and counts only its exact uninterrupted full manual result once", () => {
    const started = start();
    const first = result(song(1));
    expect(complete(started, first)).toBe(started);
    const playing = arm(started);
    for (const mode of ["segment", "autoplay", "preview", "local"] as const) {
      expect(roundTicket(playing, song(1), mode)).toBeNull();
    }
    const ticket = roundTicket(playing, song(1), "full-manual");
    expect(ticket).not.toBeNull();
    for (const value of [
      { ...first, interrupted: true }, result(song(2)), result({ ...song(1), difficulty: 5 }),
      result({ ...song(1), versionId: "12345678-1234-4123-8123-123456789abd" }),
      result(song(1), "result", Number.NaN), result(song(1), "result", 102),
    ]) expect(reducePlaySet(playing, { type: "result", ticket, result: value })).toBe(playing);
    const between = reducePlaySet(playing, { type: "result", ticket, result: first });
    expect(playSetSummary(between)).toMatchObject({ completed: 1, total: 100, status: "in-progress" });
    const second = result({ ...song(1), difficulty: 5 }, "result-2");
    expect(complete(between, second)).toBe(between);
    expect(reducePlaySet(between, { type: "arm", id: "challenge-1", index: 0 })).toBe(between);
    const next = arm(between);
    expect(complete(next, { ...second, record: { ...second.record, id: "result" } })).toBe(next);
    expect(reducePlaySet(next, { type: "result", ticket, result: second })).toBe(next);
    const finished = complete(next, second);
    expect(playSetSummary(finished)).toMatchObject({ completed: 2, total: 200, status: "complete" });
    expect(roundTicket(finished, second.record, "full-manual")).toBeNull();
    expect(arm(finished)).toBe(finished);
  });

  test("old attempts cannot count after cancellation and a fresh start", () => {
    const before = arm(start());
    const ticket = roundTicket(before, song(1), "full-manual");
    const cancelled = reducePlaySet(before, { type: "cancel" });
    const after = arm(reducePlaySet(cancelled, { type: "start", id: "challenge-2", mode: "total" }));
    expect(reducePlaySet(after, { type: "result", ticket, result: result(song(1)) })).toBe(after);
  });

  test("Dan verdict uses each game's clear, not an average; totals sum displayed precision", () => {
    for (const [firstClear, expected] of [["FAILED", "failed"], ["CLEAR", "passed"]] as const) {
      const playing = arm(start("dan", [song(1), song(2)]));
      const between = complete(playing, result(song(1), "first", 80.12345, firstClear));
      expect(playSetSummary(between)).toMatchObject({ total: 80.1235, status: "in-progress" });
      const finished = complete(arm(between), result(song(2), "second", 101 + 1e-9));
      expect(playSetSummary(finished)).toEqual({ completed: 2, total: 181.1235, status: expected });
    }
    const totalMode = complete(arm(complete(arm(start("total", [song(1), song(2)])), result(song(1), "first", 42, "FAILED"))), result(song(2), "second"));
    expect(playSetSummary(totalMode)).toEqual({ completed: 2, total: 142, status: "complete" });
  });

  test("persisted state restores safely or rejects truncated, malformed and oversized drafts", () => {
    const playing = arm(complete(arm(start()), result(song(1))));
    const before = encode(playing);
    expect(decodePlaySet(before)).toEqual(playing);
    expect(decodePlaySet(null)).toEqual(emptyPlaySet());
    for (const payload of ["{", " ".repeat(32_769), encode({ ...playing, queue: [song(1), song(1)] }),
      encode({ ...playing, challenge: { ...playing.challenge, id: "" } }),
      encode({ ...playing, challenge: { ...playing.challenge, rounds: [{ id: "bad", achievementUnits: 1e10, clear: true }] } }),
      JSON.stringify({ format: 2, ...playing }),
    ]) expect(decodePlaySet(payload)).toBeNull();
    expect(playSetHref({ ...song(1), chartId: "9223372036854775807" })).toBe("/charts/9223372036854775807/play?difficulty=4");
  });
});

const encode = (state: PlaySetState | object) => JSON.stringify({ format: 1, ...state });

import { afterEach, describe, expect, test } from "bun:test";
import {
  bestPlayRecord,
  DEFAULT_PLAY_SETTINGS,
  deletePlayRecord,
  listPlayRecords,
  loadPlaySettings,
  normalizePlaySettings,
  type PlayRecord,
  readBestPlayRecord,
  savePlayRecord,
  savePlaySettings,
} from "./play-storage";

function record(overrides: Partial<PlayRecord> = {}): PlayRecord {
  return {
    id: "run", chartId: "chart", versionId: "v1", difficulty: 4, ruleVersion: "b71c722", title: "Chart",
    at: 1000, achievement: 98.5, clear: "CLEAR", combo: 2, notes: 3,
    dxScore: 5, dxMax: 9, counts: { critical: 1, perfect: 1, great: 0, good: 0, miss: 1 },
    early: 1, late: 0, averageMs: -5, ...overrides,
  };
}

const restore: (() => void)[] = [];

function stubStorage(name: "localStorage" | "indexedDB" | "IDBKeyRange", descriptor: PropertyDescriptor) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, ...descriptor });
  restore.push(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

afterEach(() => {
  for (const reset of restore.splice(0).reverse()) reset();
});

function useLocalStorage() {
  const values = new Map<string, string>();
  stubStorage("localStorage", { value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  } });
  return values;
}

// Narrow IndexedDB event double: request success and transaction commit are separate.
function useDatabase() {
  const rows = new Map<string, PlayRecord>();
  let keyPath: string[] | undefined;
  const indexPaths = new Map<string, string>();
  const keyFor = (row: PlayRecord) => keyPath?.map((field) => row[field as keyof PlayRecord]);
  const storage = {
    opens: 0, closes: 0, reads: 0,
    seed(row: PlayRecord) { rows.set(JSON.stringify(keyFor(row)), structuredClone(row)); },
    holdCommit: null as ((finish: (error?: Error) => void) => void) | null,
    openError: null as "blocked" | "error" | null,
  };
  const db = {
    createObjectStore(_name: string, options: { keyPath: string[] }) {
      keyPath = options.keyPath;
      return { createIndex(name: string, path: string) { indexPaths.set(name, path); } };
    },
    close() { storage.closes++; },
    transaction(_name: string, mode: IDBTransactionMode, options?: IDBTransactionOptions) {
      if (mode === "readwrite") expect(options?.durability).toBe("strict");
      const tx = { error: null as Error | null, oncomplete() {}, onabort() {}, objectStore: () => store };
      const finish = (error?: Error, write?: () => void) => {
        if (error) { tx.error = error; tx.onabort(); }
        else { write?.(); tx.oncomplete(); }
      };
      const commit = (write?: () => void) => {
        if (storage.holdCommit) storage.holdCommit((error) => finish(error, write));
        else queueMicrotask(() => finish(undefined, write));
      };
      const cursorRequest = (values: PlayRecord[]) => {
        expect(mode).toBe("readonly");
        const request: { result: { value: PlayRecord; continue(): void } | null; onsuccess(): void } = {
          result: null, onsuccess() {},
        };
        const advance = () => queueMicrotask(() => {
          const value = values.shift();
          if (value) storage.reads++;
          let continued = false;
          request.result = value ? { value: structuredClone(value), continue() { continued = true; advance(); } } : null;
          request.onsuccess();
          if (!continued) queueMicrotask(() => finish());
        });
        advance();
        return request;
      };
      let deleting = false;
      const store = {
        openCursor(range: IDBKeyRange) {
          // The primary-key range is between the scope prefix and that prefix followed by an array.
          const prefix = range.lower as IDBValidKey[];
          expect(prefix).toHaveLength(3);
          expect(range.upper).toEqual([...prefix, []]);
          expect(range.upperOpen).toBe(true);
          const scoped = [...rows.values()].filter((row) => prefix.every((part, i) => keyFor(row)?.[i] === part));
          return cursorRequest(scoped.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        },
        add(value: PlayRecord) {
          expect(mode).toBe("readwrite");
          const key = JSON.stringify(keyFor(value));
          const request = { error: null as Error | null, onerror(_event: Event) {} };
          queueMicrotask(() => {
            let write: (() => void) | undefined;
            if (rows.has(key)) {
              request.error = new DOMException("Duplicate key", "ConstraintError");
              const event = new Event("error", { cancelable: true });
              request.onerror(event);
              if (!event.defaultPrevented) { finish(request.error); return; }
            } else {
              const snapshot = structuredClone(value);
              write = () => { rows.set(key, snapshot); };
            }
            commit(write);
          });
          return request;
        },
        delete(key: IDBValidKey) {
          expect(mode).toBe("readwrite");
          deleting = true;
          commit(() => { rows.delete(JSON.stringify(key)); });
        },
        index(name: string) {
          return {
            getAllKeys(id: string, count: number) {
              expect(indexPaths.get(name)).toBe("id");
              expect(count).toBe(2);
              const request = { result: [] as IDBValidKey[], onsuccess() {} };
              queueMicrotask(() => {
                request.result = [...rows].filter(([, row]) => row.id === id).slice(0, count).map(([key]) => JSON.parse(key));
                request.onsuccess();
                if (!deleting) commit();
              });
              return request;
            },
            openCursor(_range: null, direction: IDBCursorDirection) {
              expect(indexPaths.get(name)).toBe("at");
              expect(direction).toBe("prev");
              return cursorRequest([...rows.values()].sort((a, b) => b.at - a.at));
            },
          };
        },
      };
      return tx;
    },
  };
  stubStorage("IDBKeyRange", { value: {
    bound: (lower: IDBValidKey, upper: IDBValidKey, lowerOpen = false, upperOpen = false) => ({ lower, upper, lowerOpen, upperOpen }),
  } });
  stubStorage("indexedDB", { value: { open() {
    storage.opens++;
    const request = { result: db, error: new Error("Storage unavailable"), onupgradeneeded() {}, onsuccess() {}, onblocked() {}, onerror() {} };
    queueMicrotask(() => {
      if (storage.openError === "error") { request.onerror(); return; }
      if (storage.openError === "blocked") request.onblocked();
      if (!keyPath) request.onupgradeneeded();
      request.onsuccess();
    });
    return request;
  } } });
  return storage;
}

describe("play settings", () => {
  test("uses safe defaults for missing or invalid fields and clamps finite numbers independently", () => {
    expect(DEFAULT_PLAY_SETTINGS).toEqual({
      speed: 4, offsetMs: 0, judgeA: 0, judgeB: 0, volume: 80,
      hitVolume: 50, guideVolume: 0, brightness: 18, line: "simple", feedback: true, panelButtons: true,
    });
    expect(normalizePlaySettings(null)).toEqual(DEFAULT_PLAY_SETTINGS);
    expect(normalizePlaySettings([])).toEqual(DEFAULT_PLAY_SETTINGS);
    expect(normalizePlaySettings({ speed: "5", offsetMs: Infinity, judgeB: NaN, line: "sensor", feedback: 0, panelButtons: "false" }))
      .toEqual(DEFAULT_PLAY_SETTINGS);
    expect(normalizePlaySettings({
      speed: 0, offsetMs: -999, judgeA: -3, judgeB: 3, volume: -1,
      hitVolume: 101, guideVolume: 25, brightness: 50, line: "blind", feedback: false, panelButtons: false, privateField: "ignored",
    })).toEqual({
      speed: 1, offsetMs: -250, judgeA: -2, judgeB: 2, volume: 0,
      hitVolume: 100, guideVolume: 25, brightness: 40, line: "blind", feedback: false, panelButtons: false,
    });
    expect(normalizePlaySettings({ speed: 20, offsetMs: 300, judgeA: 0.5, guideVolume: 110, brightness: -4, line: "noLine" }))
      .toMatchObject({ speed: 10, offsetMs: 250, judgeA: 0.5, guideVolume: 100, brightness: 0, line: "noLine" });
  });

  test("round-trips only known settings, repairs individual values and tolerates broken JSON", () => {
    const values = useLocalStorage();
    expect(loadPlaySettings()).toEqual(DEFAULT_PLAY_SETTINGS);
    const settings = { ...DEFAULT_PLAY_SETTINGS, speed: 7.5, offsetMs: 15.25, volume: 200, feedback: false, panelButtons: false, email: "ignored" };
    expect(savePlaySettings(settings)).toBe(true);
    expect(loadPlaySettings()).toEqual({ ...DEFAULT_PLAY_SETTINGS, speed: 7.5, offsetMs: 15.25, volume: 100, feedback: false, panelButtons: false });
    expect([...values.values()][0]).not.toContain("email");
    for (const key of values.keys()) values.set(key, '{"judgeB":-0.25,"speed":"fast"}');
    expect(loadPlaySettings()).toEqual({ ...DEFAULT_PLAY_SETTINGS, judgeB: -0.25 });
    for (const key of values.keys()) values.set(key, "{");
    expect(loadPlaySettings()).toEqual(DEFAULT_PLAY_SETTINGS);
  });

  test("reports unavailable, denied and full storage on write without breaking reads", () => {
    for (const descriptor of [
      { value: undefined },
      { get() { throw new DOMException("Denied", "SecurityError"); } },
      { value: { getItem: () => null, setItem() { throw new DOMException("Full", "QuotaExceededError"); } } },
    ]) {
      stubStorage("localStorage", descriptor);
      expect(loadPlaySettings()).toEqual(DEFAULT_PLAY_SETTINGS);
      expect(savePlaySettings(DEFAULT_PLAY_SETTINGS)).toBe(false);
    }
  });
});

describe("play records", () => {
  test("rejects incomplete or invalid records before opening storage", async () => {
    const db = useDatabase();
    const invalid = [
      { id: " " }, { chartId: "" }, { versionId: "" }, { difficulty: 1.5 }, { at: NaN },
      { achievement: Infinity }, { clear: "ABORTED" }, { notes: 0 }, { combo: 4 }, { dxScore: 10 },
      { counts: { ...record().counts, miss: 0 } }, { counts: { ...record().counts, good: -1, miss: 2 } },
      { early: -1 }, { late: 3 }, { averageMs: undefined }, { averageMs: Infinity },
    ];
    for (const patch of invalid) await expect(savePlayRecord({ ...record(), ...patch } as PlayRecord)).rejects.toBeInstanceOf(TypeError);
    expect(db.opens).toBe(0);
    expect(await listPlayRecords()).toEqual([]);
  });

  test("saves one result per attempt and never mixes versions, difficulties or charts", async () => {
    useDatabase();
    const first = record({ clear: "FAILED", averageMs: null });
    const newerVersion = record({ versionId: "v2", at: 2000 });
    const otherDifficulty = record({ difficulty: 5, at: 3000 });
    const otherChart = record({ chartId: "other", at: 4000 });
    const secondAttempt = record({ id: "run2", at: 1500 });
    await savePlayRecord({ ...first, privateField: "ignored", counts: { ...first.counts, email: "ignored" } } as PlayRecord);
    await savePlayRecord(first);
    await savePlayRecord(record({ at: 5000 }));
    for (const result of [newerVersion, otherDifficulty, otherChart, secondAttempt]) await savePlayRecord(result);
    expect(await listPlayRecords()).toEqual([otherChart, otherDifficulty, newerVersion, secondAttempt, first]);
  });

  test("lists at most 200 recent records without deleting older records", async () => {
    const db = useDatabase();
    for (let at = 1; at <= 202; at++) await savePlayRecord(record({ id: `run-${at}`, at }));
    // A conflicting replay of the oldest run cannot promote it into the visible window.
    await savePlayRecord(record({ id: "run-1", at: 205 }));
    const records = await listPlayRecords();
    expect(records.map(({ at }) => at)).toEqual(Array.from({ length: 200 }, (_, i) => 202 - i));
    expect(db.reads).toBe(200);
  });

  test("reads the personal best outside the latest 200, scanning only the exact scope", async () => {
    const db = useDatabase();
    const best = record({ id: "\uffff-oldest", at: 1, achievement: 100.25 });
    await savePlayRecord(best);
    for (let at = 2; at <= 202; at++) await savePlayRecord(record({ id: `run-${at}`, at }));
    await savePlayRecord(record({ at: 203, chartId: "chart-other", achievement: 101 }));
    await savePlayRecord(record({ at: 204, versionId: "v10", achievement: 101 }));
    await savePlayRecord(record({ at: 205, difficulty: 5, achievement: 101 }));
    const recent = await listPlayRecords();
    expect(recent).toHaveLength(200);
    expect(recent.some(({ id }) => id === best.id)).toBe(false);
    const readsBefore = db.reads;
    expect(await readBestPlayRecord("chart", "v1", 4)).toEqual(best);
    expect(db.reads - readsBefore).toBe(202);
    expect(await readBestPlayRecord("chart", "v1", 6)).toBeUndefined();
  });

  test("validates stored rows and uses the same stable tie break as the in-memory helper", async () => {
    const db = useDatabase();
    const firstId = record({ id: "A", achievement: 100 });
    const secondId = record({ id: "Z", achievement: 100 });
    await savePlayRecord(secondId);
    await savePlayRecord(firstId);
    db.seed(record({ id: "broken", achievement: 101, notes: 4 }));
    expect(await readBestPlayRecord("chart", "v1", 4)).toEqual(firstId);
    expect(bestPlayRecord([secondId, firstId], "chart", "v1", 4)).toBe(firstId);
    expect(bestPlayRecord([firstId, secondId], "chart", "v1", 4)).toBe(firstId);
  });

  test("waits for commit and rejects an abort after the write request succeeds", async () => {
    const db = useDatabase();
    for (const failure of [undefined, new DOMException("Full", "QuotaExceededError")]) {
      let settled = false;
      const requestSucceeded = Promise.withResolvers<(error?: Error) => void>();
      db.holdCommit = requestSucceeded.resolve;
      const id = failure ? "abort" : "commit";
      const saving = savePlayRecord(record({ id })).finally(() => { settled = true; });
      const finish = await requestSucceeded.promise;
      await Promise.resolve();
      expect(settled).toBe(false);
      finish(failure);
      if (failure) await expect(saving).rejects.toBe(failure);
      else await saving;
    }
    expect(await listPlayRecords()).toEqual([record({ id: "commit" })]);
    expect(db.closes).toBe(3);
  });

  test("rejects when unavailable, denied or blocked, closes late connections and can retry", async () => {
    stubStorage("indexedDB", { value: undefined });
    await expect(listPlayRecords()).rejects.toBeInstanceOf(Error);
    await expect(readBestPlayRecord("chart", "v1", 4)).rejects.toBeInstanceOf(Error);
    await expect(savePlayRecord(record())).rejects.toBeInstanceOf(Error);
    stubStorage("indexedDB", { get() { throw new DOMException("Denied", "SecurityError"); } });
    await expect(listPlayRecords()).rejects.toHaveProperty("name", "SecurityError");
    const db = useDatabase();
    db.openError = "error";
    await expect(listPlayRecords()).rejects.toThrow("Storage unavailable");
    db.openError = "blocked";
    await expect(listPlayRecords()).rejects.toBeInstanceOf(Error);
    expect(db.closes).toBe(1);
    db.openError = null;
    await savePlayRecord(record());
    expect(await listPlayRecords()).toEqual([record()]);
  });

  test("deletes only the selected attempt, safely handles missing and ambiguous IDs", async () => {
    const db = useDatabase();
    await expect(deletePlayRecord(" ")).rejects.toBeInstanceOf(TypeError);
    await expect(deletePlayRecord("run", { chartId: "chart", versionId: "v1", difficulty: -1 })).rejects.toBeInstanceOf(TypeError);
    expect(db.opens).toBe(0);
    const a = record({ id: "duplicate", at: 1000 });
    const b = record({ id: "duplicate", at: 2000, versionId: "v2" });
    const c = record({ id: "unique", at: 3000 });
    for (const result of [a, b, c]) await savePlayRecord(result);
    await expect(deletePlayRecord("duplicate")).rejects.toThrow("ambiguous");
    expect(await listPlayRecords()).toEqual([c, b, a]);
    await deletePlayRecord("duplicate", { chartId: "chart", versionId: "v2", difficulty: 4 });
    await deletePlayRecord("unique");
    await deletePlayRecord("unique");
    expect(await listPlayRecords()).toEqual([a]);
  });

  test("reports a failed deletion commit without dropping the saved record", async () => {
    const db = useDatabase();
    await savePlayRecord(record());
    const pendingCommit = Promise.withResolvers<(error?: Error) => void>();
    db.holdCommit = pendingCommit.resolve;
    let settled = false;
    const deleting = deletePlayRecord("run").finally(() => { settled = true; });
    const finish = await pendingCommit.promise;
    await Promise.resolve();
    expect(settled).toBe(false);
    const failure = new DOMException("Failed to write", "UnknownError");
    finish(failure);
    await expect(deleting).rejects.toBe(failure);
    expect(await listPlayRecords()).toEqual([record()]);
  });

  test("chooses personal best by achievement, then DX score, then recency in the exact scope", () => {
    const best = record({ id: "best", achievement: 100.25, dxScore: 8, at: 3 });
    const records = Object.freeze([
      record({ chartId: "other", achievement: 101 }),
      record({ versionId: "v2", achievement: 101 }),
      record({ difficulty: 5, achievement: 101 }),
      record({ achievement: 99, dxScore: 9, at: 30 }),
      record({ achievement: 100.25, dxScore: 7, at: 30 }),
      record({ achievement: 100.25, dxScore: 8, at: 2 }),
      best,
    ]);
    expect(bestPlayRecord(records, "chart", "v1", 4)).toBe(best);
    expect(bestPlayRecord(records, "chart", "v3", 4)).toBeUndefined();
    expect(bestPlayRecord([], "chart", "v1", 4)).toBeUndefined();
  });
});

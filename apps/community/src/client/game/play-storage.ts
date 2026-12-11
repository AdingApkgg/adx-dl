export type PlaySettings = {
  speed: number;
  offsetMs: number;
  /** Judgment offset in 60 Hz frames. */
  judgeA: number;
  /** Judgment offset in 60 Hz frames. */
  judgeB: number;
  volume: number;
  hitVolume: number;
  guideVolume: number;
  brightness: number;
  line: "simple" | "noLine" | "blind";
  feedback: boolean;
  panelButtons: boolean;
};

export const DEFAULT_PLAY_SETTINGS: Readonly<PlaySettings> = Object.freeze({
  speed: 4,
  offsetMs: 0,
  judgeA: 0,
  judgeB: 0,
  volume: 80,
  hitVolume: 50,
  guideVolume: 0,
  brightness: 18,
  line: "simple",
  feedback: true,
  panelButtons: true,
});

const SETTINGS_KEY = "adxc-play-settings-v1";

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return isFiniteNumber(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function normalizePlaySettings(value: unknown): PlaySettings {
  const defaults = DEFAULT_PLAY_SETTINGS;
  if (!isObject(value)) return { ...defaults };
  const { speed, offsetMs, judgeA, judgeB, volume, hitVolume, guideVolume, brightness, line, feedback, panelButtons } = value;
  return {
    speed: clamp(speed, 1, 10, defaults.speed),
    offsetMs: clamp(offsetMs, -250, 250, defaults.offsetMs),
    judgeA: clamp(judgeA, -2, 2, defaults.judgeA),
    judgeB: clamp(judgeB, -2, 2, defaults.judgeB),
    volume: clamp(volume, 0, 100, defaults.volume),
    hitVolume: clamp(hitVolume, 0, 100, defaults.hitVolume),
    guideVolume: clamp(guideVolume, 0, 100, defaults.guideVolume),
    brightness: clamp(brightness, 0, 40, defaults.brightness),
    line: line === "simple" || line === "noLine" || line === "blind" ? line : defaults.line,
    feedback: typeof feedback === "boolean" ? feedback : defaults.feedback,
    panelButtons: typeof panelButtons === "boolean" ? panelButtons : defaults.panelButtons,
  };
}

export function loadPlaySettings(): PlaySettings {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (raw != null) return normalizePlaySettings(JSON.parse(raw));
  } catch {
    // A denied read or corrupt JSON shouldn't prevent the player from starting.
  }
  return { ...DEFAULT_PLAY_SETTINGS };
}

export function savePlaySettings(settings: PlaySettings): boolean {
  try {
    globalThis.localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizePlaySettings(settings)));
    return true;
  } catch {
    return false;
  }
}

export type PlayRecord = {
  id: string;
  chartId: string;
  versionId: string;
  difficulty: number;
  ruleVersion: "b71c722" | "c2ed50a";
  title: string;
  at: number;
  achievement: number;
  clear: "FAILED" | "CLEAR" | "FC" | "FC+" | "AP" | "AP+";
  combo: number;
  notes: number;
  dxScore: number;
  dxMax: number;
  counts: { critical: number; perfect: number; great: number; good: number; miss: number };
  early: number;
  late: number;
  averageMs: number | null;
};

const DB_NAME = "adxc-play-records";
const RECORDS = "records";
const BY_TIME = "at";
const BY_ID = "id";
const MAX_LIST_RECORDS = 200;

function isId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isClear(value: unknown): value is PlayRecord["clear"] {
  return value === "FAILED" || value === "CLEAR" || value === "FC" || value === "FC+" || value === "AP" || value === "AP+";
}

// Project only the record schema: account data or other UI fields never get copied to disk.
function validatedRecord(value: unknown): PlayRecord | undefined {
  if (!isObject(value)) return;
  const { id, chartId, versionId, difficulty, title, at, achievement, clear, combo, notes,
    dxScore, dxMax, counts, early, late, averageMs } = value;
  const ruleVersion = value.ruleVersion === "c2ed50a" ? "c2ed50a" : value.ruleVersion === undefined || value.ruleVersion === "b71c722" ? "b71c722" : null;
  if (!isId(id) || !isId(chartId) || !isId(versionId) || !isCount(difficulty) || ruleVersion === null || typeof title !== "string"
    || !isCount(at) || !isFiniteNumber(achievement) || achievement < 0 || !isClear(clear)
    || !isCount(notes) || notes === 0 || !isCount(combo) || combo > notes
    || !isCount(dxScore) || !isCount(dxMax) || dxScore > dxMax
    || !isCount(early) || !isCount(late) || early + late > notes
    || (averageMs !== null && !isFiniteNumber(averageMs)) || !isObject(counts)) return;
  const { critical, perfect, great, good, miss } = counts;
  if (!isCount(critical) || !isCount(perfect) || !isCount(great) || !isCount(good) || !isCount(miss)
    || critical + perfect + great + good + miss !== notes) return;
  return { id, chartId, versionId, difficulty, ruleVersion, title, at, achievement, clear, combo, notes, dxScore, dxMax,
    counts: { critical, perfect, great, good, miss }, early, late, averageMs };
}

function openRecords(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const factory = globalThis.indexedDB;
    if (!factory) { reject(new Error("Play record storage unavailable")); return; }
    const request = factory.open(DB_NAME, 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Play record storage upgrade blocked"));
    };
    request.onupgradeneeded = () => {
      if (blocked) { request.transaction?.abort(); return; }
      const store = request.result.createObjectStore(RECORDS, { keyPath: ["chartId", "versionId", "difficulty", "id"] });
      store.createIndex(BY_TIME, "at");
      store.createIndex(BY_ID, "id");
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open play record storage"));
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

async function withRecords<T>(mode: "readonly" | "readwrite", run: (store: IDBObjectStore) => T): Promise<T> {
  const db = await openRecords();
  try {
    return await new Promise((resolve, reject) => {
      // Prefer durable commits for personal scores when the browser supports this hint.
      const tx = db.transaction(RECORDS, mode, mode === "readwrite" ? { durability: "strict" } : undefined);
      tx.onabort = () => reject(tx.error ?? new Error("Play record transaction aborted"));
      try {
        const result = run(tx.objectStore(RECORDS));
        tx.oncomplete = () => resolve(result);
      } catch (error) {
        reject(error);
        tx.abort();
      }
    });
  } finally {
    db.close();
  }
}

/** Latest 200 valid records; a storage failure rejects rather than appearing as empty history. */
export function listPlayRecords(): Promise<PlayRecord[]> {
  return withRecords("readonly", (store) => {
    const records: PlayRecord[] = [];
    const request = store.index(BY_TIME).openCursor(null, "prev");
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const record = validatedRecord(cursor.value);
      if (record) records.push(record);
      if (records.length < MAX_LIST_RECORDS) cursor.continue();
    };
    return records;
  });
}

/** Rejects incomplete records. Replaying an existing attempt leaves the original unchanged. */
export async function savePlayRecord(record: PlayRecord): Promise<void> {
  const value = validatedRecord(record);
  if (!value) throw new TypeError("Invalid or incomplete play record");
  await withRecords("readwrite", (store) => {
    const request = store.add(value);
    request.onerror = (event) => {
      // A duplicate primary key is a successful no-op, but only once the transaction completes.
      if (request.error?.name === "ConstraintError") event.preventDefault();
    };
  });
}

/** Deletes one attempt after UI confirmation. An unscoped ID shared by multiple charts/versions/difficulties is rejected. */
export async function deletePlayRecord(
  id: string, scope?: Pick<PlayRecord, "chartId" | "versionId" | "difficulty">,
): Promise<void> {
  if (!isId(id)) throw new TypeError("Invalid play record ID");
  if (scope !== undefined) {
    const { chartId, versionId, difficulty } = scope;
    if (!isId(chartId) || !isId(versionId) || !isCount(difficulty)) throw new TypeError("Invalid play record scope");
    await withRecords("readwrite", (store) => { store.delete([chartId, versionId, difficulty, id]); });
    return;
  }
  const result = await withRecords("readwrite", (store) => {
    const result = { ambiguous: false };
    const request = store.index(BY_ID).getAllKeys(id, 2);
    request.onsuccess = () => {
      const [key] = request.result;
      if (request.result.length > 1) result.ambiguous = true;
      else if (key !== undefined) store.delete(key);
    };
    return result;
  });
  if (result.ambiguous) throw new Error("Play record ID is ambiguous; specify its chart, version and difficulty");
}

function isBetterRecord(record: PlayRecord, best: PlayRecord | undefined): boolean {
  if (!best) return true;
  if (record.achievement !== best.achievement) return record.achievement > best.achievement;
  if (record.dxScore !== best.dxScore) return record.dxScore > best.dxScore;
  if (record.at !== best.at) return record.at > best.at;
  return record.id < best.id;
}

export function bestPlayRecord(
  records: readonly PlayRecord[], chartId: string, versionId: string, difficulty: number, ruleVersion: PlayRecord["ruleVersion"] = "b71c722",
): PlayRecord | undefined {
  let best: PlayRecord | undefined;
  for (const record of records) {
    if (record.chartId !== chartId || record.versionId !== versionId || record.difficulty !== difficulty || record.ruleVersion !== ruleVersion) continue;
    if (isBetterRecord(record, best)) best = record;
  }
  return best;
}

/** Finds the best valid record in the full history for one chart, version and difficulty. */
export async function readBestPlayRecord(
  chartId: string, versionId: string, difficulty: number, ruleVersion: PlayRecord["ruleVersion"] = "b71c722",
): Promise<PlayRecord | undefined> {
  if (!isId(chartId) || !isId(versionId) || !isCount(difficulty)) throw new TypeError("Invalid play record scope");
  const { best } = await withRecords("readonly", (store) => {
    const result: { best?: PlayRecord } = {};
    const prefix = [chartId, versionId, difficulty];
    // IndexedDB orders arrays after strings, so this upper bound includes every possible string ID.
    const request = store.openCursor(IDBKeyRange.bound(prefix, [...prefix, []], false, true));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const record = validatedRecord(cursor.value);
      if (record && record.ruleVersion === ruleVersion && isBetterRecord(record, result.best)) result.best = record;
      cursor.continue();
    };
    return result;
  });
  return best;
}

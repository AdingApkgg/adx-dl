import { strFromU8, unzipSync } from "fflate";
import type { Song } from "./source";

// One short-lived worker per cold shard. The caller shares it between readers
// and terminates it when the last reader cancels. No UI thread decompression.
type Request = { group: number; hash: string };

function openCache() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("inote-p0-shards", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("packs");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Chart cache blocked"));
  });
}

function cached(db: IDBDatabase, group: number) {
  return new Promise<ArrayBuffer | undefined>((resolve, reject) => {
    const request = db.transaction("packs").objectStore("packs").get(group);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function save(db: IDBDatabase, group: number, bytes: ArrayBuffer) {
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("packs", "readwrite");
    transaction.objectStore("packs").put(bytes, group);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

async function digest(bytes: ArrayBuffer) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, n => n.toString(16).padStart(2, "0")).join("");
}

async function unpack({ hash, group }: Request) {
  // Keep at most one version per group. Never trust the slot number alone.
  const db = await openCache().catch(() => undefined);
  try {
    let compressed = db && await cached(db, group).catch(() => undefined);
    const hit = compressed instanceof ArrayBuffer && await digest(compressed) === hash;
    if (!compressed || !hit) {
      const response = await fetch(`/chart-shards/${hash}.pack`, { cache: "force-cache" });
      if (!response.ok) throw new Error("Missing chart shard");
      compressed = await response.arrayBuffer();
      if (await digest(compressed) !== hash) throw new Error("Chart shard checksum mismatch");
    }
    const files = unzipSync(new Uint8Array(compressed));
    const logic = files["logic.bin"];
    if (!logic || !files["index.json"]) throw new Error("Incomplete chart shard");
    const songs: Song[] = JSON.parse(strFromU8(files["index.json"]));
    if (db && !hit) await save(db, group, compressed).catch(() => undefined);
    return { logic, songs };
  } finally {
    db?.close();
  }
}

self.onmessage = async (event: MessageEvent<Request>) => {
  try {
    const result = await unpack(event.data);
    self.postMessage(result, { transfer: [result.logic.buffer] });
  } catch {
    self.postMessage(null);
  }
};

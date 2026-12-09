import { PLAY_LOCAL_LIMITS, type PlayLocalFiles } from "./play-local";

export const PLAY_LOCAL_SAVED_LIMITS = { songs: 8, bytes: 128 * 1024 * 1024 } as const;
export type SavedPlayLocalSong = { id: number; title: string; bytes: number };

const DB_NAME = "adxc-play-local-songs";
const SONGS = "songs";
const FILES = "files";

function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const factory = globalThis.indexedDB;
    if (!factory) { reject(new Error("Local song storage unavailable")); return; }
    const request = factory.open(DB_NAME, 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Local song storage blocked"));
    };
    request.onupgradeneeded = () => {
      if (blocked) { request.transaction?.abort(); return; }
      request.result.createObjectStore(SONGS, { keyPath: "id", autoIncrement: true });
      request.result.createObjectStore(FILES);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open local song storage"));
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

async function transact<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction, done: (value: T) => void) => void): Promise<T> {
  const db = await openLibrary();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error("Local song storage transaction aborted"));
      try { run(tx, value => { result = value; }); }
      catch (error) { tx.abort(); reject(error); }
    });
  } finally { db.close(); }
}

/** Reading the library list never loads chart or media files. */
export function listSavedPlayLocalSongs(): Promise<SavedPlayLocalSong[]> {
  return transact([SONGS], "readonly", (tx, done) => {
    const request = tx.objectStore(SONGS).getAll(undefined, PLAY_LOCAL_SAVED_LIMITS.songs);
    request.onsuccess = () => done((request.result as SavedPlayLocalSong[]).reverse());
  });
}

export function readSavedPlayLocalSong(id: number): Promise<PlayLocalFiles | undefined> {
  return transact([FILES], "readonly", (tx, done) => {
    const request = tx.objectStore(FILES).get(id);
    request.onsuccess = () => done(request.result as PlayLocalFiles | undefined);
  });
}

/** Save only the explicitly approved original files. Count and byte checks share the write transaction. */
export async function savePlayLocalSong(title: string, { maidata, audio, cover, video }: PlayLocalFiles): Promise<SavedPlayLocalSong> {
  const files = { maidata, audio, ...(cover && { cover }), ...(video && { video }) };
  let bytes = 0;
  for (const role of ["maidata", "audio", "cover", "video"] as const) {
    const file = files[role];
    if (!file && (role === "cover" || role === "video")) continue;
    if (!(file instanceof File) || file.size <= 0 || file.size > PLAY_LOCAL_LIMITS[role]) throw new Error("Invalid local song files");
    bytes += file.size;
  }
  if (bytes > PLAY_LOCAL_LIMITS.total) throw new Error("Invalid local song size");
  const result = await transact<SavedPlayLocalSong | null>([SONGS, FILES], "readwrite", (tx, done) => {
    const songs = tx.objectStore(SONGS);
    const request = songs.getAll(undefined, PLAY_LOCAL_SAVED_LIMITS.songs);
    request.onsuccess = () => {
      const saved = request.result as SavedPlayLocalSong[];
      if (saved.length >= PLAY_LOCAL_SAVED_LIMITS.songs || saved.reduce((sum, item) => sum + item.bytes, bytes) > PLAY_LOCAL_SAVED_LIMITS.bytes) {
        done(null);
        return;
      }
      const meta = { title: title.slice(0, 240), bytes };
      const added = songs.add(meta);
      added.onsuccess = () => {
        const id = added.result as number;
        tx.objectStore(FILES).add(files, id);
        done({ id, ...meta });
      };
    };
  });
  if (!result) throw new DOMException("Local song storage limit reached", "QuotaExceededError");
  return result;
}

export function removeSavedPlayLocalSong(id: number): Promise<void> {
  return transact([SONGS, FILES], "readwrite", (tx, done) => {
    tx.objectStore(SONGS).delete(id);
    tx.objectStore(FILES).delete(id);
    done(undefined);
  });
}

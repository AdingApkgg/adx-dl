import type { LocalChartDraft } from "./local-draft";

type StoredFile = File | { content: ArrayBuffer; name: string; type: string; lastModified: number } | null;
type RecordData = Omit<LocalChartDraft, "file" | "studio"> & {
  file: StoredFile;
  studio?: { source: string; media: Record<"audio" | "cover" | "video", StoredFile> };
};
type StoredDraft = RecordData & { ownerId: string };

function readDraft({ file, studio, ...fields }: StoredDraft): LocalChartDraft {
  const restore = (value: StoredFile) => value && "content" in value
    ? new File([value.content], value.name, { type: value.type, lastModified: value.lastModified }) : value;
  const media = studio?.media;
  return {
    ...fields, file: restore(file),
    studio: studio && media ? { source: studio.source, media: {
      audio: restore(media.audio), cover: restore(media.cover), video: restore(media.video),
    } } : undefined,
  };
}

// Some WebKit sessions can store ArrayBuffers but fail every Blob write.
// Only materialize bytes after that specific error, outside the transaction.
async function binaryDraft(draft: LocalChartDraft): Promise<RecordData> {
  const pack = async (file: File | null): Promise<StoredFile> => file && ({
    content: await file.arrayBuffer(), name: file.name, type: file.type, lastModified: file.lastModified,
  });
  const { file, studio, ...fields } = draft;
  const media = studio?.media;
  return {
    ...fields, file: await pack(file),
    studio: studio && media ? { source: studio.source, media: {
      audio: await pack(media.audio), cover: await pack(media.cover), video: await pack(media.video),
    } } : undefined,
  };
}

const storeName = "drafts";

function openDrafts() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("adxc-author-drafts", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: ["ownerId", "id"] }).createIndex("ownerId", "ownerId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, resolve: (value: T) => void) => void): Promise<T> {
  const db = await openDrafts();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      let result: T;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error ?? Error("LOCAL_DRAFT_CHANGED"));
      run(transaction.objectStore(storeName), value => { result = value; });
    });
  } finally {
    db.close();
  }
}

export function getLocalDraft(ownerId: string, id: string) {
  return transact<StoredDraft | undefined>("readonly", (store, resolve) => {
    const request = store.get([ownerId, id]);
    request.onsuccess = () => resolve(request.result);
  }).then(record => record && readDraft(record));
}

export function listLocalDrafts(ownerId: string) {
  return transact<StoredDraft[]>("readonly", (store, resolve) => {
    const request = store.index("ownerId").getAll(ownerId);
    request.onsuccess = () => resolve((request.result as StoredDraft[]).sort((a, b) => b.updatedAt - a.updatedAt));
  }).then(records => records.map(readDraft));
}

export function addLocalDrafts(ownerId: string, drafts: readonly LocalChartDraft[]) {
  return transact<void>("readwrite", (store, resolve) => {
    const updatedAt = Date.now();
    for (const draft of drafts) store.add({ ...draft, ownerId, revision: 1, updatedAt } satisfies StoredDraft);
    resolve();
  });
}

export async function saveLocalDraft(ownerId: string, draft: LocalChartDraft) {
  try {
    return await writeLocalDraft(ownerId, draft, draft);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "UnknownError" && /Blob\/File data/i.test(error.message))) throw error;
    // Recheck the revision in a new transaction after the asynchronous read.
    return writeLocalDraft(ownerId, draft, await binaryDraft(draft));
  }
}

function writeLocalDraft(ownerId: string, draft: LocalChartDraft, record: RecordData) {
  return transact<LocalChartDraft>("readwrite", (store, resolve) => {
    const request = store.get([ownerId, draft.id]);
    request.onsuccess = () => {
      const current = request.result as StoredDraft | undefined;
      if ((current?.revision ?? 0) !== draft.revision) { store.transaction.abort(); return; }
      const version = { revision: draft.revision + 1, updatedAt: Date.now() };
      store.put({ ...record, ...version, ownerId } satisfies StoredDraft);
      resolve({ ...draft, ...version });
    };
  });
}

export function removeLocalDraft(ownerId: string, draft: LocalChartDraft) {
  return transact<void>("readwrite", (store, resolve) => {
    const key = [ownerId, draft.id];
    const request = store.get(key);
    request.onsuccess = () => {
      const current = request.result as StoredDraft | undefined;
      if (current && current.revision !== draft.revision) { store.transaction.abort(); return; }
      store.delete(key);
      resolve();
    };
  });
}

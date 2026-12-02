import type { LocalChartDraft } from "./local-draft";

type StoredDraft = LocalChartDraft & { ownerId: string };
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
  return transact<LocalChartDraft | undefined>("readonly", (store, resolve) => {
    const request = store.get([ownerId, id]);
    request.onsuccess = () => resolve(request.result);
  });
}

export function listLocalDrafts(ownerId: string) {
  return transact<LocalChartDraft[]>("readonly", (store, resolve) => {
    const request = store.index("ownerId").getAll(ownerId);
    request.onsuccess = () => resolve((request.result as StoredDraft[]).sort((a, b) => b.updatedAt - a.updatedAt));
  });
}

export function addLocalDrafts(ownerId: string, drafts: readonly LocalChartDraft[]) {
  return transact<void>("readwrite", (store, resolve) => {
    const updatedAt = Date.now();
    for (const draft of drafts) store.add({ ...draft, ownerId, revision: 1, updatedAt } satisfies StoredDraft);
    resolve();
  });
}

export function saveLocalDraft(ownerId: string, draft: LocalChartDraft) {
  return transact<LocalChartDraft>("readwrite", (store, resolve) => {
    const request = store.get([ownerId, draft.id]);
    request.onsuccess = () => {
      const current = request.result as StoredDraft | undefined;
      if ((current?.revision ?? 0) !== draft.revision) { store.transaction.abort(); return; }
      const next = { ...draft, revision: draft.revision + 1, updatedAt: Date.now() };
      store.put({ ...next, ownerId } satisfies StoredDraft);
      resolve(next);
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

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { meQuery, refreshMe } from "../queries/me";
import { getRenderApi } from "../lib/browser";
import { watchImportIdentity } from "./identity";
import type { ImportStore, ImportSnapshot } from "./store";

const EMPTY: ImportSnapshot = { scope: null, rows: [], persistent: false, capable: false, busy: false, failure: null, single: null };
const emptySnapshot = () => EMPTY;
const emptySubscribe = () => () => {};
const Context = createContext<{ store: ImportStore | null; snapshot: ImportSnapshot; actor: string | null } | null>(null);
let current: ImportStore | null = null;
export async function clearDeviceImports() { await current?.clear(); }

export function ImportProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<ImportStore | null>(null);
  const [suspended, setSuspended] = useState(false);
  const client = useQueryClient();
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const identityAttempt = useRef(0);
  const snapshot = useSyncExternalStore(store?.subscribe ?? emptySubscribe, store?.getSnapshot ?? emptySnapshot, store?.getServerSnapshot ?? emptySnapshot);
  const scope = !suspended && me?.status === "active" ? me.id : null;
  const needsStore = scope !== null && store === null;

  useEffect(() => {
    if (!needsStore) return;
    let cancelled = false;
    void import("./store").then(({ ImportStore }) => {
      if (!cancelled) setStore(new ImportStore());
    }).catch(error => { if (!cancelled) console.error("Could not load the import queue", error); });
    return () => { cancelled = true; };
  }, [needsStore]);
  // Loading the queue must not invalidate an identity check started by the lightweight watcher.
  useEffect(() => () => { ++identityAttempt.current; }, [client]);
  useEffect(() => {
    function revalidate() {
      const attempt = ++identityAttempt.current;
      setSuspended(true);
      void refreshMe(client, getRenderApi()).then(() => {
        if (attempt === identityAttempt.current) setSuspended(false);
      }).catch(() => {});
    }
    if (!store) {
      // Keep this tab aware of sign-in elsewhere without initializing the import queue.
      const unwatch = watchImportIdentity(revalidate);
      return unwatch;
    }
    current = store;
    const disconnect = store.connect(revalidate);
    return () => {
      if (current === store) current = null;
      disconnect();
    };
  }, [store, client]);
  useEffect(() => { void store?.activate(scope); }, [store, scope, snapshot.scope]);

  const safe = scope && scope === snapshot.scope ? snapshot : EMPTY;
  const unfinished = safe.rows.filter(row => !["saved", "cancelled"].includes(row.phase)).length;
  return <Context.Provider value={{ store, snapshot: safe, actor: scope }}>{children}{safe.scope && (unfinished || safe.single) ?
    <aside aria-label={m.author_dock()} className="fixed bottom-20 right-3 z-40 max-w-[calc(100vw-1.5rem)] rounded-lg border bg-background p-3 shadow-lg">
      <Link className="underline" to={safe.single?.origin ?? localizeHref("/me/imports")}>{m.author_dock()} · {safe.single ? 1 : unfinished}</Link>
      {safe.busy ? <button type="button" className="ml-3 underline" onClick={() => store?.pause()}>{m.author_pause()}</button> : null}
    </aside> : null}</Context.Provider>;
}
export const useImports = () => useContext(Context);

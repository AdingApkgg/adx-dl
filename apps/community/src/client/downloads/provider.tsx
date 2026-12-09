import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { meQuery, refreshMe } from "../queries/me";
import { getRenderApi } from "../lib/browser";
import type { DownloadStore, DownloadSnapshot } from "./store";

const EMPTY: DownloadSnapshot = { scope: null, jobs: [], history: [], persistent: false, busy: false, failure: null };
const emptySnapshot = () => EMPTY;
const emptySubscribe = () => () => {};
const Context = createContext<{ store: DownloadStore; snapshot: DownloadSnapshot } | null>(null);
let currentStore: DownloadStore | null = null;
export async function clearDeviceDownloads() { await currentStore?.clear(); }

export function DownloadProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<DownloadStore | null>(null);
  const [suspended, setSuspended] = useState(false);
  const queryClient = useQueryClient();
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const snapshot = useSyncExternalStore(store?.subscribe ?? emptySubscribe, store?.getSnapshot ?? emptySnapshot, store?.getServerSnapshot ?? emptySnapshot);
  const scope = suspended || me === undefined ? null : me === null ? "anonymous" : me.status === "active" ? me.id : "inactive";
  const identityAttempt = useRef(0);

  useEffect(() => {
    // Restore device queues only in the browser, also on unrelated routes.
    let cancelled = false;
    void import("./store").then(({ DownloadStore }) => {
      if (!cancelled) setStore(new DownloadStore());
    }).catch(error => { if (!cancelled) console.error("Could not load the download queue", error); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!store) return;
    currentStore = store;
    const disconnect = store.connect(() => {
      const attempt = ++identityAttempt.current;
      setSuspended(true);
      void refreshMe(queryClient, getRenderApi()).then(() => {
        if (attempt === identityAttempt.current) setSuspended(false);
      }).catch(() => {});
    });
    return () => {
      if (currentStore === store) currentStore = null;
      ++identityAttempt.current;
      disconnect();
    };
  }, [store, queryClient]);
  useEffect(() => { if (scope) void store?.activate(scope); }, [store, scope, snapshot.scope]);

  const safe = scope && snapshot.scope === scope ? snapshot : EMPTY;
  return <Context.Provider value={store ? { store, snapshot: safe } : null}>{children}</Context.Provider>;
}
export const useDownloads = () => useContext(Context);

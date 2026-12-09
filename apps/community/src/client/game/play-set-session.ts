import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  decodePlaySet, emptyPlaySet, type PlaySetAction, type PlaySetResult, type PlaySetRunMode, type PlaySetState,
  type PlaySetTicket as RoundTicket, reducePlaySet, roundTicket,
} from "./play-set";

const STORAGE_PREFIX = "adxc.play.set.v1:";
const unavailable = Symbol("unavailable");
const loading = Symbol("loading");
const listeners = new Set<() => void>();
const storageKey = (actorId: string | null) => `${STORAGE_PREFIX}${JSON.stringify(actorId)}`;
const serverSnapshot = (): typeof loading => loading;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function snapshot(actorId: string | null) {
  try { return window.sessionStorage.getItem(storageKey(actorId)); }
  catch { return unavailable; }
}

function unpack(raw: string | null) {
  const decoded = decodePlaySet(raw);
  return { state: decoded ?? emptyPlaySet(), corrupted: !decoded };
}

export function readPlaySet(actorId: string | null) {
  const raw = snapshot(actorId);
  return raw === unavailable ? null : unpack(raw);
}

type Commit = { status: "saved" | "unchanged"; state: PlaySetState } | { status: "unavailable" };

export function commitPlaySet(actorId: string | null, action: PlaySetAction): Commit {
  const previous = readPlaySet(actorId);
  if (!previous) return { status: "unavailable" };
  const state = reducePlaySet(previous.state, action);
  if (state === previous.state) return { status: "unchanged", state };
  try { window.sessionStorage.setItem(storageKey(actorId), JSON.stringify({ format: 1, ...state })); }
  catch { return { status: "unavailable" }; }
  for (const notify of listeners) notify();
  return { status: "saved", state };
}

export type PlaySetTicket = Readonly<RoundTicket & { actorId: string | null }>;

/** Capture only on launch of a public full manual run, not on completion or from practice. */
export function capturePlaySetRound(actorId: string | null, identity: RoundTicket["scope"], mode: PlaySetRunMode): PlaySetTicket | null {
  const draft = readPlaySet(actorId);
  if (!draft) return null;
  const ticket = roundTicket(draft.state, identity, mode);
  return ticket && { ...ticket, actorId };
}

/** Independent of personal history/score saving. True only for a newly persisted round. */
export function recordPlaySetResult(actorId: string | null, ticket: PlaySetTicket | null, result: PlaySetResult): boolean {
  return !!ticket && ticket.actorId === actorId && commitPlaySet(actorId, { type: "result", ticket, result }).status === "saved";
}

export function usePlaySet(actorId: string | null) {
  const getSnapshot = useCallback(() => snapshot(actorId), [actorId]);
  const raw = useSyncExternalStore<string | null | typeof unavailable | typeof loading>(subscribe, getSnapshot, serverSnapshot);
  return useMemo(() => {
    if (raw === loading) return { status: "loading" } as const;
    if (raw === unavailable) return { status: "unavailable" } as const;
    return { status: "ready", ...unpack(raw) } as const;
  }, [raw]);
}

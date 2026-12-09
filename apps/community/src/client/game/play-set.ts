import { isPublicChartId } from "@/shared/chart-public-id";
import type { ChartDifficulty } from "@/shared/charts";
import type { PlayResult } from "./wm-player";

export const MAX_PLAY_SET_ITEMS = 8;
export const MIN_PLAY_SET_ITEMS = 2;
const SCALE = 10_000;
const MAX_ACHIEVEMENT = 101;
const MAX_STORAGE_LENGTH = 32_768;
const VERSION_ID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

type Scope = { chartId: string; versionId: string; difficulty: number };
export type PlaySetItem = Scope & { difficulty: ChartDifficulty; title: string };
export type PlaySetMode = "total" | "dan";
export type PlaySetRunMode = "full-manual" | "segment" | "autoplay" | "preview" | "local";
export type PlaySetResult = Pick<PlayResult, "interrupted"> & {
  record: Pick<PlayResult["record"], "id" | "chartId" | "versionId" | "difficulty" | "achievement" | "clear">;
};
export type PlaySetTicket = Readonly<{ challengeId: string; index: number; scope: Scope }>;

type Round = { id: string; achievementUnits: number; clear: boolean };
export type PlaySetChallenge = { id: string; mode: PlaySetMode; armed: boolean; rounds: readonly Round[] };
export type PlaySetState = { queue: readonly PlaySetItem[]; challenge: PlaySetChallenge | null };
export type PlaySetAction =
  | { type: "add"; item: unknown }
  | { type: "move"; index: number; by: -1 | 1 }
  | { type: "remove"; index: number }
  | { type: "clear" | "cancel" }
  | { type: "start"; id: string; mode: PlaySetMode }
  | { type: "arm"; id: string; index: number }
  | { type: "result"; ticket: PlaySetTicket | null; result: PlaySetResult };

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const boundedId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 80;
const setMode = (value: unknown): value is PlaySetMode => value === "dan" || value === "total";
export const emptyPlaySet = (): PlaySetState => ({ queue: [], challenge: null });

export function isPlaySetItem(value: unknown): value is PlaySetItem {
  return object(value) && typeof value.chartId === "string" && isPublicChartId(value.chartId)
    && typeof value.versionId === "string" && VERSION_ID.test(value.versionId)
    && typeof value.difficulty === "number" && Number.isInteger(value.difficulty) && value.difficulty >= 1 && value.difficulty <= 7
    && typeof value.title === "string" && value.title.length <= 512 && value.title.trim().length > 0;
}

export function playSetScopeKey({ chartId, versionId, difficulty }: Scope): string {
  return `${chartId}/${versionId}/${difficulty}`;
}

export function samePlaySetScope(a: Scope | null | undefined, b: Scope | null | undefined): boolean {
  return !!a && !!b && a.chartId === b.chartId && a.versionId === b.versionId && a.difficulty === b.difficulty;
}

export function playSetHref(item: PlaySetItem): string {
  return `/charts/${encodeURIComponent(item.chartId)}/play?difficulty=${item.difficulty}`;
}

function cleanItem({ chartId, versionId, difficulty, title }: PlaySetItem): PlaySetItem {
  return { chartId, versionId, difficulty, title };
}

export function decodePlaySet(raw: string | null): PlaySetState | null {
  if (raw === null) return emptyPlaySet();
  if (raw.length > MAX_STORAGE_LENGTH) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!object(value) || value.format !== 1 || !Array.isArray(value.queue) || value.queue.length > MAX_PLAY_SET_ITEMS
      || !value.queue.every(isPlaySetItem)) return null;
    const queue = value.queue.map(cleanItem);
    if (new Set(queue.map(playSetScopeKey)).size !== queue.length) return null;
    const challenge = value.challenge;
    if (challenge === null) return { queue, challenge };
    if (queue.length < MIN_PLAY_SET_ITEMS || !object(challenge) || !boundedId(challenge.id) || !setMode(challenge.mode)
      || typeof challenge.armed !== "boolean" || !Array.isArray(challenge.rounds)
      || challenge.rounds.length > queue.length || (challenge.armed && challenge.rounds.length === queue.length)) return null;
    const rounds: Round[] = [];
    for (const round of challenge.rounds) {
      if (!object(round) || !boundedId(round.id) || typeof round.achievementUnits !== "number"
        || !Number.isInteger(round.achievementUnits) || round.achievementUnits < 0 || round.achievementUnits > MAX_ACHIEVEMENT * SCALE
        || typeof round.clear !== "boolean" || rounds.some(saved => saved.id === round.id)) return null;
      rounds.push({ id: round.id, achievementUnits: round.achievementUnits, clear: round.clear });
    }
    return { queue, challenge: { id: challenge.id, mode: challenge.mode, armed: challenge.armed, rounds } };
  } catch {
    return null;
  }
}

export function pendingPlaySetItem(state: PlaySetState): PlaySetItem | undefined {
  return state.challenge ? state.queue[state.challenge.rounds.length] : undefined;
}

export function roundTicket(state: PlaySetState, identity: Scope, mode: PlaySetRunMode): PlaySetTicket | null {
  const { challenge } = state;
  const item = pendingPlaySetItem(state);
  if (mode !== "full-manual" || !challenge?.armed || !item || !samePlaySetScope(item, identity)) return null;
  const { chartId, versionId, difficulty } = item;
  return { challengeId: challenge.id, index: challenge.rounds.length, scope: { chartId, versionId, difficulty } };
}

export function reducePlaySet(state: PlaySetState, action: PlaySetAction): PlaySetState {
  const { queue, challenge } = state;
  switch (action.type) {
    case "add": {
      const item = action.item;
      if (challenge || queue.length >= MAX_PLAY_SET_ITEMS || !isPlaySetItem(item) || queue.some(old => samePlaySetScope(item, old))) return state;
      return { queue: [...queue, cleanItem(item)], challenge };
    }
    case "move": {
      const { index, by } = action;
      if (challenge || !Number.isInteger(index) || !queue[index] || !queue[index + by]) return state;
      const next = [...queue];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return { queue: next, challenge };
    }
    case "remove":
      return !challenge && queue[action.index] ? { queue: queue.filter((_, index) => index !== action.index), challenge } : state;
    case "clear":
      return !challenge && queue.length ? emptyPlaySet() : state;
    case "start":
      return !challenge && queue.length >= MIN_PLAY_SET_ITEMS && boundedId(action.id) && setMode(action.mode)
        ? { queue, challenge: { id: action.id, mode: action.mode, armed: false, rounds: [] } } : state;
    case "cancel":
      return challenge ? { queue, challenge: null } : state;
    case "arm":
      return challenge && !challenge.armed && challenge.id === action.id && challenge.rounds.length === action.index && queue[action.index]
        ? { queue, challenge: { ...challenge, armed: true } } : state;
    case "result": {
      const { ticket, result: { interrupted, record } } = action;
      if (interrupted !== false || !ticket || !challenge?.armed || ticket.challengeId !== challenge.id
        || ticket.index !== challenge.rounds.length || !samePlaySetScope(ticket.scope, queue[ticket.index])
        || !samePlaySetScope(ticket.scope, record) || !boundedId(record.id) || challenge.rounds.some(round => round.id === record.id)
        || !Number.isFinite(record.achievement) || record.achievement < 0 || record.achievement > MAX_ACHIEVEMENT + 1e-8
        || !["FAILED", "CLEAR", "FC", "FC+", "AP", "AP+"].includes(record.clear)) return state;
      const round = { id: record.id, achievementUnits: Math.round(record.achievement * SCALE), clear: record.clear !== "FAILED" && record.achievement >= 80 };
      return { queue, challenge: { ...challenge, armed: false, rounds: [...challenge.rounds, round] } };
    }
  }
}

export function formatPlaySetUnits(units: number): string {
  return (units / SCALE).toFixed(4);
}

export function playSetSummary({ queue, challenge }: PlaySetState) {
  const completed = challenge?.rounds.length ?? 0;
  const total = (challenge?.rounds.reduce((units, round) => units + round.achievementUnits, 0) ?? 0) / SCALE;
  const status = !challenge ? "draft" : completed < queue.length ? "in-progress" : challenge.mode === "total" ? "complete"
    : challenge.rounds.every(round => round.clear) ? "passed" : "failed";
  return { completed, total, status } as const;
}

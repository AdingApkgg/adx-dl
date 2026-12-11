import { queryOptions } from "@tanstack/react-query";
import { type ApiClient, expectOk, okJson } from "@/shared/api-client";
import type {
  PlayRecord, PlayScoreBoardDto, PlayScoreDeleteDto, PlayScoreHistoryDto, PlayScoreHistoryQuery, PlayScoreHistorySaveDto, PlayScoreScope, PlayScoreSubmitDto,
} from "@/shared/play-scores";

export type ScoreBoardScope = PlayScoreScope & { chartId: string };

const options = (actorId: string | null, signal?: AbortSignal) => ({
  init: { cache: "no-store" as const, signal },
  headers: { "content-type": "application/json", ...(actorId ? { "X-AstroDX-Actor": actorId } : {}) },
});

const boardParams = ({ chartId, versionId, difficulty, ruleVersion }: ScoreBoardScope) => ({
  param: { id: chartId }, query: { versionId, difficulty: String(difficulty), ruleVersion },
});

export function playScoresApi(api: ApiClient) {
  const route = api.api.v1["play-scores"];
  const board = route.charts[":id"];
  return {
    scores: async (scope: ScoreBoardScope, actorId: string | null, signal?: AbortSignal): Promise<PlayScoreBoardDto> =>
      okJson(await board.$get(boardParams(scope), options(actorId, signal))),
    publish: async ({ chartId, versionId, difficulty, ruleVersion }: ScoreBoardScope, actorId: string, runId: string): Promise<PlayScoreSubmitDto> =>
      okJson(await board.$post({ param: { id: chartId }, json: { versionId, difficulty, ruleVersion, runId } }, options(actorId))),
    withdraw: async (scope: ScoreBoardScope, actorId: string): Promise<PlayScoreDeleteDto> =>
      okJson(await board.$delete(boardParams(scope), options(actorId))),
    history: async (actorId: string, filters: PlayScoreHistoryQuery, signal?: AbortSignal): Promise<PlayScoreHistoryDto> => {
      const { chartId, versionId, difficulty, ruleVersion } = filters;
      return okJson(await route.history.$get({ query: { chartId, versionId, difficulty: difficulty === undefined ? undefined : String(difficulty), ruleVersion } }, options(actorId, signal)));
    },
    save: async (actorId: string, json: PlayRecord): Promise<PlayScoreHistorySaveDto> =>
      okJson(await route.history.$post({ json }, options(actorId))),
    remove: async (actorId: string, id: string): Promise<void> => {
      await expectOk(await route.history[":id"].$delete({ param: { id } }, options(actorId)));
    },
  };
}

export const gameBoardsKey = ["play-scores", "board"] as const;
export const gameHistoryKey = (actorId: string | null) => ["play-scores", "history", actorId] as const;
export function gameBoardQuery(api: ApiClient, scope: ScoreBoardScope, actorId: string | null) {
  return queryOptions({
    queryKey: [...gameBoardsKey, scope.chartId, scope.versionId, scope.difficulty, scope.ruleVersion, actorId] as const,
    queryFn: ({ signal }) => playScoresApi(api).scores(scope, actorId, signal),
  });
}
export function gameHistoryQuery(api: ApiClient, actorId: string | null, filters: PlayScoreHistoryQuery) {
  return queryOptions({
    enabled: actorId !== null,
    queryKey: [...gameHistoryKey(actorId), filters.chartId, filters.versionId, filters.difficulty, filters.ruleVersion] as const,
    queryFn: ({ signal }) => {
      if (!actorId) throw new Error("Account required");
      return playScoresApi(api).history(actorId, filters, signal);
    },
  });
}

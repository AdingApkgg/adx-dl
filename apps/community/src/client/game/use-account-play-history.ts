import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getBrowserApi, getRenderApi } from "@/client/lib/browser";
import { gameBoardsKey, gameHistoryKey, gameHistoryQuery, playScoresApi } from "@/client/queries/play-scores";
import type { PlayScoreHistoryQuery } from "@/shared/play-scores";
import type { PlayRecord } from "./play-storage";

export function useAccountPlayHistory(actorId: string | null, filters: PlayScoreHistoryQuery) {
  const client = useQueryClient();
  const query = useQuery(gameHistoryQuery(getRenderApi(), actorId, filters));
  return {
    records: query.data?.items ?? [],
    best: query.data?.best ?? undefined,
    status: query.isError ? "error" as const : query.isPending ? "loading" as const : "ready" as const,
    async save(record: PlayRecord) {
      if (!actorId) throw new Error("Account required");
      await playScoresApi(getBrowserApi()).save(actorId, record);
      void client.invalidateQueries({ queryKey: gameHistoryKey(actorId) });
    },
    async remove(id: string) {
      if (!actorId) throw new Error("Account required");
      await playScoresApi(getBrowserApi()).remove(actorId, id);
      void client.invalidateQueries({ queryKey: gameHistoryKey(actorId) });
      void client.invalidateQueries({ queryKey: gameBoardsKey });
    },
  };
}

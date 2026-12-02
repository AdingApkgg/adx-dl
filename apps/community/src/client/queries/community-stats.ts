import { okJson, type ApiClient } from "@/shared/api-client";
import type { ChartStats, CommunityStats, LeaderboardFilters, StatsRanking } from "@/shared/community-stats";

const fresh = { init: { cache: "no-store" as const } };
export const chartStatsKey = (publicId: string) => ["chart-statistics", publicId] as const;

export function statsApi(api: ApiClient) {
  const routes = api.api.v1.stats;
  return {
    total: async (): Promise<CommunityStats> => okJson(await routes.$get(undefined, fresh)),
    leaderboard: async (query: LeaderboardFilters): Promise<{ items: StatsRanking[] }> =>
      okJson(await routes.leaderboard.$get({ query }, fresh)),
    chart: async (id: string): Promise<ChartStats> => okJson(await routes.charts[":id"].$get({ param: { id } }, fresh)),
    like: async (id: string, liked: boolean) => okJson(await routes.charts[":id"].like.$put({ param: { id }, json: { liked } }, fresh)),
  };
}

import { z } from "zod";
import { isPublicChartId } from "./chart-public-id";
import { DOWNLOAD_BATCH_LIMIT } from "./downloads";

export const statMetrics = ["views", "downloads", "likes", "favorites"] as const;
export type StatMetric = typeof statMetrics[number];
export type Engagement = Record<StatMetric, number>;
export type ChartStats = Engagement & { liked: boolean };
export type StatsRanking = Engagement & { publicId: string; title: string; plays?: number };
export type LeaderboardRanking = StatsRanking & { plays: number };
export type CommunityStats = Engagement & { charts: number; top: StatsRanking[] };
export type DashStats = {
  totals: CommunityStats;
  period: Engagement;
  series: Array<Engagement & { day: string }>;
  top: StatsRanking[];
};
export const statsFilters = z.object({
  days: z.enum(["7", "30", "90"]).optional(),
  sort: z.enum(statMetrics).optional(),
}).strict();
export type StatsFilters = z.infer<typeof statsFilters>;
export const leaderboardFilters = statsFilters.extend({ days: z.enum(["7", "30", "90", "all"]).optional() });
// The public leaderboard can rank plays without changing dashboard engagement filters.
export const leaderboardMetrics = [...statMetrics, "plays"] as const;
export type LeaderboardMetric = typeof leaderboardMetrics[number];
export const leaderboardApiFilters = leaderboardFilters.extend({ sort: z.enum(leaderboardMetrics).optional() });
export type LeaderboardFilters = z.infer<typeof leaderboardApiFilters>;
export const chartActivityInput = z.object({
  metric: z.enum(["views", "downloads"]),
  publicIds: z.array(z.string().refine(isPublicChartId)).min(1).max(DOWNLOAD_BATCH_LIMIT),
}).strict();
export const chartPlayInput = z.object({
  publicId: z.string().refine(isPublicChartId),
  versionId: z.uuid(),
  difficulty: z.literal([1, 2, 3, 4, 5, 6, 7]),
}).strict();
export type ChartPlayInput = z.infer<typeof chartPlayInput>;

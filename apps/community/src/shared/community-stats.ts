import { z } from "zod";
import { isPublicChartId } from "./chart-public-id";
import { DOWNLOAD_BATCH_LIMIT } from "./downloads";

export const statMetrics = ["views", "downloads", "likes", "favorites"] as const;
export type StatMetric = typeof statMetrics[number];
export type Engagement = Record<StatMetric, number>;
export type ChartStats = Engagement & { liked: boolean };
export type StatsRanking = Engagement & { publicId: string; title: string };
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
export type LeaderboardFilters = z.infer<typeof leaderboardFilters>;
export const chartActivityInput = z.object({
  metric: z.enum(["views", "downloads"]),
  publicIds: z.array(z.string().refine(isPublicChartId)).min(1).max(DOWNLOAD_BATCH_LIMIT),
}).strict();

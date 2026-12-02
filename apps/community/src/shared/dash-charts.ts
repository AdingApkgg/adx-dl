import type { DashChart } from "./dash";

export const DASH_CHART_SEARCH_LIMIT = 120;
export const dashChartStatuses = ["public", "moderated"] as const satisfies readonly DashChart["status"][];
export type DashChartFilters = { q?: string; status?: DashChart["status"] };

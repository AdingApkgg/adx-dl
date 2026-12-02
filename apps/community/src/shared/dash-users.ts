import type { DashUser } from "./dash";

export const DASH_USER_SEARCH_LIMIT = 96;
export const DASH_USER_NEAR_QUOTA_PERCENT = 80;
export const dashUserStatuses = ["active", "pending_deletion"] as const;
export const dashUserQuotaFilters = ["default", "custom", "near_limit", "at_limit"] as const;

export type DashUserQuotaFilter = typeof dashUserQuotaFilters[number];
export type DashUserFilters = { q?: string; status?: DashUser["status"]; quota?: DashUserQuotaFilter };

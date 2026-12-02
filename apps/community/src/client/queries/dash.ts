import type { DashStats, StatsFilters } from "@/shared/community-stats";
import { type ApiClient, okJson } from "@/shared/api-client";
import type { DashMediaDetail, DashMediaFilter, DashMediaPage } from "@/shared/dash-media";
import type { DashReportsPage, ReportResolutionInput, ReportResolutionResult } from "@/shared/community-social";
import type { DashAccess, DashOverview, DashUsersPage, DashChartsPage, DashStatus, DashChart, DashModerateInput, DashUser } from "@/shared/dash";
import type { DashUserFilters } from "@/shared/dash-users";
import type { DashChartFilters } from "@/shared/dash-charts";

/** Never share/cache administrative data between navigations or accounts. */
export function dashApi(api: ApiClient) {
  const routes = api.api.v1.dash;
  const fresh = { init: { cache: "no-store" as const } };
  return {
    access: async (): Promise<DashAccess> => okJson(await routes.access.$get(undefined, fresh)),
    statistics: async (query: StatsFilters): Promise<DashStats> => okJson(await routes.stats.$get({ query }, fresh)),
    overview: async (): Promise<DashOverview> => okJson(await routes.overview.$get(undefined, fresh)),
    users: async (query: DashUserFilters & { cursor?: string } = {}): Promise<DashUsersPage> =>
      okJson(await routes.users.$get({ query: { limit: "24", ...query } }, fresh)),
    setUserQuota: async (publicId: string, quotaBytes: number | null): Promise<Pick<DashUser, "chartQuotaBytes" | "chartQuotaOverrideBytes">> =>
      okJson(await routes.users[":publicId"].quota.$put({ param: { publicId }, json: { quotaBytes } }, fresh)),
    charts: async (query: DashChartFilters & { cursor?: string } = {}): Promise<DashChartsPage> =>
      okJson(await routes.charts.$get({ query: { limit: "24", ...query } }, fresh)),
    media: async (query: DashMediaFilter & { page?: string }): Promise<DashMediaPage> =>
      okJson(await routes.media.$get({ query }, fresh)),
    mediaDetail: async (key: string, page: number): Promise<DashMediaDetail> =>
      okJson(await routes.media[":key"].$get({ param: { key }, query: { page: String(page) } }, fresh)),
    saveMediaNote: async (key: string, note: string): Promise<{ note: string }> =>
      okJson(await routes.media[":key"].note.$put({ param: { key }, json: { note } }, fresh)),
    reports: async (status = "open", cursor?: string, ticket?: string): Promise<DashReportsPage> => okJson(await routes.reports.$get({ query: { status, ...(cursor ? { cursor } : {}), ...(ticket ? {ticket} : {}) } }, fresh)),
    resolveReport: async (id: string, input: ReportResolutionInput): Promise<ReportResolutionResult> => okJson(await routes.reports[":id"].resolution.$post({ param: { id }, json: input }, fresh)),
    status: async (): Promise<DashStatus> => okJson(await routes.status.$get(undefined, fresh)),
    moderate: async (id: string, input: DashModerateInput): Promise<DashChart> => okJson(await routes.charts[":id"].moderation.$post({ param: { id }, json: input }, fresh)),
  };
}

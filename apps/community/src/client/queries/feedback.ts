import { okJson, type ApiClient } from "@/shared/api-client";
import type {
  DashFeedbackFilter, DashFeedbackPage, FeedbackDetail, FeedbackFilter, FeedbackPage, FeedbackUpdate, SurveyInput, TicketInput,
} from "@/shared/feedback";

const fresh = { init: { cache: "no-store" as const } };
type Created = { id: string; existing: boolean };
export function feedbackApi(api: ApiClient) {
  const routes = api.api.v1.feedback;
  const dash = api.api.v1.dash.feedback;
  return {
    list: async (query: FeedbackFilter): Promise<FeedbackPage> =>
      okJson(await routes.$get({ query }, fresh)),
    adminList: async (query: DashFeedbackFilter): Promise<DashFeedbackPage> =>
      okJson(await dash.$get({ query }, fresh)),
    read: async (id: string, admin: boolean): Promise<FeedbackDetail> =>
      okJson(await (admin ? dash : routes)[":id"].$get({ param: { id } }, fresh)),
    ticket: async (json: TicketInput): Promise<Created> => okJson(await routes.$post({ json }, fresh)),
    survey: async (json: SurveyInput): Promise<Created> => okJson(await dash.$post({ json }, fresh)),
    update: async (id: string, json: FeedbackUpdate) =>
      okJson(await dash[":id"].$patch({ param: { id }, json }, fresh)),
    answer: async (id: string, answers: number[]) =>
      okJson(await routes[":id"].answers.$put({ param: { id }, json: { answers } }, fresh)),
  };
}

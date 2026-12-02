import { z } from "zod";

export const feedbackStatuses = ["open", "planned", "in_progress", "resolved", "closed"] as const;
export const feedbackKinds = ["bug", "suggestion", "survey"] as const;
export const feedbackQueues = ["waiting", "open-surveys", "hidden"] as const;
export type FeedbackStatus = typeof feedbackStatuses[number];
export type FeedbackKind = typeof feedbackKinds[number];
export type FeedbackQueue = typeof feedbackQueues[number];

function publicText(max: number) {
  return z.string().trim().min(1).max(max).refine(value => !/\p{Cc}/u.test(value.replace(/[\t\r\n]/gu, "")));
}
const fields = { title: publicText(120), body: publicText(4000) };
export const ticketInput = z.object({ ...fields, kind: z.enum(["bug", "suggestion"]) }).strict();
export const surveyQuestion = z.object({
  title: publicText(160),
  options: z.array(publicText(120)).min(2).max(8)
    .refine(values => new Set(values.map(value => value.toLowerCase())).size === values.length),
}).strict();
export const surveyInput = z.object({ ...fields, questions: z.array(surveyQuestion).min(1).max(8) }).strict();
export const feedbackUpdateInput = z.object({
  revision: z.number().int().min(1).max(2147483646),
  status: z.enum(feedbackStatuses),
  response: z.union([publicText(2000), z.literal("")]),
  hidden: z.boolean(),
}).strict();
export const surveyAnswersInput = z.object({ answers: z.array(z.number().int().min(0).max(7)).min(1).max(8) }).strict();
export const feedbackFilter = z.object({
  q: z.string().trim().max(120).refine(value => !/[\p{Cc}]/u.test(value)).optional(),
  status: z.enum(feedbackStatuses).optional(),
  kind: z.enum(feedbackKinds).optional(),
  cursor: z.string().max(512).optional(),
}).strict();
export const dashFeedbackFilter = feedbackFilter.extend({ queue: z.enum(feedbackQueues).optional() });

export type FeedbackFilter = z.infer<typeof feedbackFilter>;
export type DashFeedbackFilter = z.infer<typeof dashFeedbackFilter>;
export type TicketInput = z.infer<typeof ticketInput>;
export type SurveyInput = z.infer<typeof surveyInput>;
export type FeedbackUpdate = z.infer<typeof feedbackUpdateInput>;
export type SurveyQuestion = z.infer<typeof surveyQuestion>;
export type FeedbackSummary = {
  id: string; title: string; kind: FeedbackKind; status: FeedbackStatus;
  author: { name: string; publicId: string | null } | null;
  createdAt: string; updatedAt: string; hidden: boolean;
};
export type FeedbackDetail = FeedbackSummary & {
  body: string; response: string; revision: number; questions: SurveyQuestion[];
  ballots: number; results: number[][]; answers: number[] | null;
};
export type FeedbackPage = { items: FeedbackSummary[]; nextCursor: string | null };
export type FeedbackQueueCounts = Record<FeedbackQueue | "all", number>;
export type DashFeedbackPage = FeedbackPage & { counts: FeedbackQueueCounts };

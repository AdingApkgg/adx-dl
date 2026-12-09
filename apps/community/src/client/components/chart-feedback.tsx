import { m } from "@/paraglide/messages.js";
import type { ChartFeedbackState } from "@/shared/discussions";

export function chartFeedbackStatusLabel(status: ChartFeedbackState["status"]) {
  return { open: m.chart_feedback_open, acknowledged: m.chart_feedback_acknowledged, fixed: m.chart_feedback_fixed }[status]();
}

export function ChartFeedbackBadge({ feedback }: { feedback: ChartFeedbackState }) {
  return <div className="flex flex-wrap items-center gap-2 text-base">
    <span className="community-status">{feedback.kind === "issue" ? m.chart_feedback_issue() : m.chart_feedback_suggestion()}</span>
    <span className="community-status is-accent">{chartFeedbackStatusLabel(feedback.status)}</span>
    {feedback.fixVersionNumber === null ? null : <span>{m.chart_feedback_fix_version({ version: String(feedback.fixVersionNumber) })}</span>}
  </div>;
}

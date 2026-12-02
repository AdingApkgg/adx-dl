import { FeedbackEntry } from "../components/feedback-ui";
import { feedbackDetail } from "../lib/feedback";
import { DashError } from "../components/dash-ui";
import type { Route } from "./+types/dash-feedback-detail";

export { headers } from "../lib/dash";
export function loader({ context, url, params }: Route.LoaderArgs) {
  return feedbackDetail(context, url, params.id, true);
}
export default function FeedbackRoute({ loaderData }: Route.ComponentProps) {
  return <FeedbackEntry entry={loaderData} admin />;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <DashError error={error} />;
}

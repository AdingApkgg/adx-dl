import { FeedbackEntry } from "../components/feedback-ui";
import { feedbackDetail } from "../lib/feedback";
import { ErrorCard } from "../components/error-card";
import type { Route } from "./+types/feedback-detail";

export { headers } from "../lib/feedback";
export function loader({ context, url, params }: Route.LoaderArgs) {
  return feedbackDetail(context, url, params.id);
}
export default function FeedbackRoute({ loaderData }: Route.ComponentProps) {
  return <main className="community-reading space-y-5"><FeedbackEntry entry={loaderData} /></main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ErrorCard error={error} />;
}

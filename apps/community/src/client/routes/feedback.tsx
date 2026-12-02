import { FeedbackIndex } from "../components/feedback-ui";
import { feedbackList } from "../lib/feedback";
import { ErrorCard } from "../components/error-card";
import type { Route } from "./+types/feedback";

export { headers } from "../lib/feedback";
export function loader({ context, url }: Route.LoaderArgs) {
  return feedbackList(context, url);
}
export default function FeedbackRoute({ loaderData }: Route.ComponentProps) {
  return <main className="community-reading space-y-5"><FeedbackIndex page={loaderData} /></main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ErrorCard error={error} />;
}

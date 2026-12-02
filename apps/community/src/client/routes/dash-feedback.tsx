import { FeedbackIndex } from "../components/feedback-ui";
import { feedbackList } from "../lib/feedback";
import { DashError } from "../components/dash-ui";
import type { Route } from "./+types/dash-feedback";

export { headers } from "../lib/dash";
export function loader({ context, url }: Route.LoaderArgs) {
  return feedbackList(context, url, true);
}
export default function FeedbackRoute({ loaderData }: Route.ComponentProps) {
  return <FeedbackIndex page={loaderData} admin />;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <DashError error={error} />;
}

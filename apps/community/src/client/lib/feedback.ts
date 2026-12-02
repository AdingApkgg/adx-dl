import { data, type RouterContextProvider } from "react-router";
import { ApiError } from "@/shared/api-client";
import { dashFeedbackFilter, feedbackFilter } from "@/shared/feedback";
import { apiContext } from "@/shared/router-context";
import { dashHeaders, loadDash } from "./dash";
import { feedbackApi } from "../queries/feedback";

const publicHeaders = { "Cache-Control": "private, no-store" };
export function headers() { return publicHeaders; }
export function feedbackList(context: Readonly<RouterContextProvider>, url: URL) {
  const query = feedbackFilter.safeParse(Object.fromEntries([...url.searchParams].filter(([, value]) => value !== "")));
  if (!query.success) throw data(null, { status: 400, headers: publicHeaders });
  return loadFeedback(context, url, false, () => feedbackApi(context.get(apiContext)).list(query.data));
}

export function dashFeedbackList(context: Readonly<RouterContextProvider>, url: URL) {
  const query = dashFeedbackFilter.safeParse(Object.fromEntries([...url.searchParams].filter(([, value]) => value !== "")));
  if (!query.success) throw data(null, { status: 400, headers: dashHeaders });
  return loadDash(context, url, () => feedbackApi(context.get(apiContext)).adminList(query.data));
}

export function feedbackDetail(context: Readonly<RouterContextProvider>, url: URL, id: string, admin = false) {
  return loadFeedback(context, url, admin, () => feedbackApi(context.get(apiContext)).read(id, admin));
}

async function loadFeedback<T>(context: Readonly<RouterContextProvider>, url: URL, admin: boolean, read: () => Promise<T>) {
  if (admin) return loadDash(context, url, read);
  try { return data(await read(), { headers: publicHeaders }); }
  catch (error) { throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: publicHeaders }); }
}

import { useState } from "react";
import { Form, Link, useLocation, useRevalidator, useSearchParams } from "react-router";

import { Button } from "@/client/components/ui/button";
import { Select } from "@/client/components/ui/form-controls";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import { isPublicChartId } from "@/shared/chart-public-id";
import { chartFeedbackStatuses, type ChartFeedbackItem, type ChartFeedbackUpdate } from "@/shared/discussions";

import { ChartFeedbackBadge, chartFeedbackStatusLabel } from "../components/chart-feedback";
import { discussionDifficultyName, DiscussionError, DiscussionIdentity, DiscussionPager, formatTimestamp, loadDiscussion, PrivateDiscussionGuard, useDiscussionTask } from "../components/discussion-ui";
import { PageTitle, textLinkClass } from "../components/page-title";
import { SocialEmpty } from "../components/social-ui";
import { getBrowserApi } from "../lib/browser";
import { discussionApi } from "../queries/discussions";
import type { Route } from "./+types/chart-feedback-queue";

export { headers, shouldRevalidate } from "../components/discussion-ui";

function filters(params: URLSearchParams) {
  const chart = params.get("chart");
  return {
    chart: chart && isPublicChartId(chart) ? chart : undefined,
    status: chartFeedbackStatuses.find(status => status === params.get("status")),
  };
}

export function loader({ context, url }: Route.LoaderArgs) {
  return loadDiscussion(context, url, api => api.chartFeedback({
    ...filters(url.searchParams), cursor: url.searchParams.get("cursor") ?? undefined,
  }), true);
}

export function meta() {
  return [{ title: `${m.chart_feedback_title()} - ${m.site_name()}` }, { name: "robots", content: "noindex, nofollow" }];
}

export default function ChartFeedbackQueue({ loaderData }: Route.ComponentProps) {
  const { page, userId } = loaderData;
  if (!userId) return null;
  return <PrivateDiscussionGuard userId={userId}>
    <FeedbackQueue key={userId} page={page} userId={userId} />
  </PrivateDiscussionGuard>;
}

function FeedbackQueue({ page, userId }: { page: Route.ComponentProps["loaderData"]["page"]; userId: string }) {
  const [params] = useSearchParams();
  const { key } = useLocation();
  const [savedAt, setSavedAt] = useState<string>();
  const { chart, status } = filters(params);
  const base = localizeHref("/me/workbench/feedback");
  return <main className="community-workbench-page space-y-6">
    <Link className={textLinkClass} to={localizeHref("/me/workbench")}>{m.author_workbench()}</Link>
    <PageTitle description={m.chart_feedback_hint()}>{m.chart_feedback_title()}</PageTitle>
    <Form key={`${chart ?? ""}/${status ?? ""}`} method="get" action={base} className="community-filter flex flex-wrap items-end gap-3">
      {chart ? <input type="hidden" name="chart" value={chart} /> : null}
      <label className="grid gap-1 text-base font-medium">{m.chart_feedback_state()}
        <Select name="status" defaultValue={status ?? ""} className="min-h-11 rounded border bg-background px-2">
          <option value="">{m.discussion_all()}</option>
          {chartFeedbackStatuses.map(value => <option key={value} value={value}>{chartFeedbackStatusLabel(value)}</option>)}
        </Select>
      </label>
      <Button type="submit" variant="outline" className="min-h-11">{m.discussion_apply()}</Button>
      {chart || status ? <Button asChild variant="ghost" className="min-h-11"><Link to={base}>{m.ui_clear_filters()}</Link></Button> : null}
    </Form>
    {savedAt === key ? <p role="status" className="text-base">{m.chart_feedback_saved()}</p> : null}
    {page.items.length ? <div className="space-y-4">
      {page.items.map(item => <FeedbackRow key={item.id} item={item} userId={userId} onSaved={() => setSavedAt(key)} />)}
    </div> : <SocialEmpty title={m.chart_feedback_empty()} />}
    <DiscussionPager nextCursor={page.nextCursor} />
  </main>;
}

function FeedbackRow({ item, userId, onSaved }: { item: ChartFeedbackItem; userId: string; onSaved: () => void }) {
  const { message, feedback } = item;
  const task = useDiscussionTask();
  const revalidator = useRevalidator();
  const canFix = item.currentVersionNumber > item.sourceVersionNumber;
  const href = localizeHref(`/charts/${item.chartPublicId}`) + (item.sourceVersionId === item.currentVersionId ? `#message-${message.id}` : "");
  async function update(input: ChartFeedbackUpdate) {
    const saved = await task.run(async () => {
      try {
        await discussionApi(getBrowserApi()).updateChartFeedback(item.id, input, userId);
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) void revalidator.revalidate();
        throw error;
      }
    });
    if (saved) {
      onSaved();
      await revalidator.revalidate();
    }
  }
  return <article className="community-panel space-y-3">
    <h2 className="break-words font-semibold"><Link className={textLinkClass} to={href}>{item.chartTitle}</Link></h2>
    <ChartFeedbackBadge feedback={feedback} />
    <div className="flex flex-wrap items-center gap-2 text-base text-muted-foreground">
      <span>{m.chart_feedback_source_version({ version: String(item.sourceVersionNumber) })}</span>
      {message.difficulty ? <span>{discussionDifficultyName(message.difficulty)}</span> : null}
      {message.timestampMs !== null ? <span>{formatTimestamp(message.timestampMs)}</span> : null}
    </div>
    <DiscussionIdentity author={message.author} />
    <p className="whitespace-pre-wrap break-words text-base leading-6">{message.body}</p>
    {feedback.status !== "fixed" ? <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {feedback.status === "open" ? <Button type="button" variant="outline" disabled={task.pending} onClick={() => {
          void update({ status: "acknowledged", expectedRevision: feedback.revision });
        }}>{m.chart_feedback_acknowledge()}</Button> : null}
        <Button type="button" disabled={task.pending || !canFix} onClick={() => {
          void update({ status: "fixed", expectedRevision: feedback.revision, fixVersionId: item.currentVersionId });
        }}>{m.chart_feedback_mark_fixed()}</Button>
      </div>
      <p className="text-base text-muted-foreground">{canFix
        ? m.chart_feedback_fix_using({ version: String(item.currentVersionNumber) })
        : m.chart_feedback_no_fix_version()}</p>
    </div> : null}
    {task.feedback}
  </article>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DiscussionError error={error} />; }

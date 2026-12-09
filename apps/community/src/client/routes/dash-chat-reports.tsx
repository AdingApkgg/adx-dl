import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { data, Link, useLocation, useRevalidator } from "react-router";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import { apiContext } from "@/shared/router-context";
import { DashEmpty, DashError, DashFacts, DashSection, DashViewHeading } from "../components/dash-ui";
import { PrivateDiscussionGuard, useDiscussionTask } from "../components/discussion-ui";
import { getRenderApi } from "../lib/browser";
import { dashHeaders } from "../lib/dash";
import { useViewerDateFormatter } from "../lib/local-time";
import { loginHref, requireUser } from "../lib/require-user";
import { adminChatApi } from "../queries/chat";
import type { Route } from "./+types/dash-chat-reports";

export { headers } from "../lib/dash";

export async function loader({ context, request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const me = await requireUser(context, url);
  if (!me.isAdmin || me.status !== "active") throw data(null, { status: 403, headers: dashHeaders });
  const status = url.searchParams.get("status") === "resolved" ? "resolved" : "pending";
  try {
    const { reports } = await adminChatApi(context.get(apiContext), me.id).reports(status, request.signal);
    return data({ accountId: me.id, reports, status }, { headers: dashHeaders });
  } catch (error) {
    throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: dashHeaders });
  }
}

export default function DashChatReports({ loaderData }: Route.ComponentProps) {
  return <PrivateDiscussionGuard userId={loaderData.accountId} admin>
    <ReportQueue key={`${loaderData.accountId}/${loaderData.status}`} {...loaderData} />
  </PrivateDiscussionGuard>;
}

const reportPath = "/dash/chat-reports";

function ReportQueue({ accountId, reports, status }: Route.ComponentProps["loaderData"]) {
  const formatDate = useViewerDateFormatter();
  const [selected, select] = useState<string | null>(null);
  const revalidator = useRevalidator();
  const active = reports.find(report => report.id === selected);
  return <div className="space-y-4">
    <DashViewHeading title={m.chat_admin_reports()} />
    <nav aria-label={m.report_status_filter()} className="flex flex-wrap gap-2">
      <Button asChild variant={status === "pending" ? "default" : "outline"}><Link to={localizeHref(reportPath)}>{m.report_open()}</Link></Button>
      <Button asChild variant={status === "resolved" ? "default" : "outline"}><Link to={`${localizeHref(reportPath)}?status=resolved`}>{m.report_resolved()}</Link></Button>
    </nav>
    {reports.length ? <ul className="dash-section space-y-2">
      {reports.map(report => <li key={report.id}>
        <Button type="button" variant={active?.id === report.id ? "secondary" : "ghost"}
          onClick={() => select(report.id)} aria-current={active?.id === report.id ? "true" : undefined}
          className="min-h-11 w-full justify-start whitespace-normal text-start">
          {m.chat_admin_report_entry({
            reporter: report.reporterPublicId ?? m.dash_unknown(), reported: report.reportedPublicId ?? m.dash_unknown(), time: formatDate(report.createdAt),
          })}
        </Button>
      </li>)}
    </ul> : <DashEmpty />}
    {active ? <ReportEvidence key={active.id} accountId={accountId} reportId={active.id} onResolved={() => {
      select(null);
      void revalidator.revalidate();
    }} /> : null}
  </div>;
}

function ReportEvidence({ accountId, reportId, onResolved }: { accountId: string; reportId: string; onResolved: () => void }) {
  const formatDate = useViewerDateFormatter();
  const api = adminChatApi(getRenderApi(), accountId);
  const location = useLocation();
  const task = useDiscussionTask();
  const query = useQuery({
    queryKey: ["me", "chat-admin", accountId, reportId],
    queryFn: ({ signal }) => api.evidence(reportId, signal),
    gcTime: 0,
  });
  const report = query.isError ? undefined : query.data?.report;

  async function resolve(resolution: "dismissed" | "handled") {
    if (await task.run(() => api.resolve(reportId, resolution))) onResolved();
  }

  return <DashSection title={m.chat_admin_evidence()} className="space-y-3">
    {query.isPending ? <p role="status">{m.chat_loading()}</p> : null}
    {query.isError ? <Alert role="alert" variant="destructive">
      {query.error instanceof ApiError && ["REAUTH_REQUIRED", "SESSION_NOT_FRESH"].includes(query.error.code)
        ? <><span>{m.dash_reauth()} </span><a className="underline" href={loginHref(location.pathname + location.search, { reauth: "1" })}>{m.settings_reauth()}</a></>
        : m.chat_unavailable()}
    </Alert> : null}
    {report ? <>
      <DashFacts rows={[
        { label: m.chat_report_reason(), value: <span className="whitespace-pre-wrap break-words">{report.reason}</span> },
        { label: m.chat_admin_evidence(), value: <span className="whitespace-pre-wrap break-words">{report.evidenceText ?? m.chat_unavailable()}</span> },
        { label: m.chat_admin_message_time(), value: formatDate(report.messageCreatedAt) },
      ]} />
      {report.status === "pending" ? <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void resolve("handled")} disabled={task.pending}>{m.chat_admin_mark_handled()}</Button>
        <Button type="button" variant="outline" onClick={() => void resolve("dismissed")} disabled={task.pending}>{m.chat_admin_dismiss()}</Button>
      </div> : <p className="text-base">{report.resolution === "handled" ? m.chat_admin_handled() : m.chat_admin_dismissed()}</p>}
    </> : null}
    {task.feedback}
  </DashSection>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }

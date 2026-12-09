import { Select } from "@/client/components/ui/form-controls";
import { useQuery, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { data, Link, redirect, useSearchParams } from "react-router";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { Input } from "@/client/components/ui/input";
import { Skeleton } from "@/client/components/ui/skeleton";
import { Textarea } from "@/client/components/ui/textarea";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import { isPublicChartId } from "@/shared/chart-public-id";
import { isPublicUserId } from "@/shared/user-public-id";
import { CHAT_MESSAGE_MAX, CHAT_RECIPIENT_QUERY_MAX, CHAT_REPORT_REASON_MAX, CHAT_REQUEST_MAX, isChatRecipientQuery, type ChatRequestPolicy, type ChatThread } from "@/shared/chat";
import { apiContext } from "@/shared/router-context";
import { PrivateDiscussionGuard, useDiscussionTask } from "../components/discussion-ui";
import { ErrorCard } from "../components/error-card";
import { PageTitle } from "../components/page-title";
import { ProfileObservationDetails } from "../components/profile-observation-details";
import { accountErrorRedirect } from "../lib/account-errors";
import { getRenderApi } from "../lib/browser";
import { useChatLive } from "../lib/chat-live";
import { LocalTime } from "../components/local-time";
import { requireUser } from "../lib/require-user";
import { chatApi, chatKey, inboxQuery, threadMessagesQuery } from "../queries/chat";
import { refreshMe } from "../queries/me";
import { userQuery } from "../queries/user";
import type { Route } from "./+types/messages";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export function headers() { return privateHeaders; }

export function meta() {
  return [{ title: `${m.chat_title()} · ${m.site_name()}` }, { name: "robots", content: "noindex, nofollow" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const me = await requireUser(context, url);
  if (me.status !== "active") throw redirect(localizeHref("/account-deletion"), { headers: privateHeaders });
  try {
    const inbox = await chatApi(context.get(apiContext), me.id).inbox(request.signal);
    return data({ accountId: me.id, publicId: me.publicId, inbox }, { headers: privateHeaders });
  } catch (error) {
    const next = accountErrorRedirect(error, url.pathname + url.search);
    if (next) throw redirect(next, { headers: privateHeaders });
    throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: privateHeaders });
  }
}

function chatError(error: unknown) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 429) return m.chat_rate_limited();
  if (status === 403 || status === 404) return m.chat_unavailable();
  if (status === 409) return m.chat_conflict();
  if (status === 400) return m.chat_invalid();
  return m.chat_retry();
}

function usable(text: string, max: number) {
  return text.trim() !== "" && [...text.trim()].length <= max;
}

function threadStatus(thread: ChatThread) {
  if (thread.status === "pending") return thread.initiatedByMe ? m.chat_request_sent() : m.chat_request_received();
  return thread.status === "accepted" ? m.chat_active() : m.chat_closed();
}

export default function Messages({ loaderData }: Route.ComponentProps) {
  return <PrivateDiscussionGuard userId={loaderData.accountId}>
    <Inbox key={loaderData.accountId} {...loaderData} />
  </PrivateDiscussionGuard>;
}

function Inbox({ accountId, publicId, inbox }: Route.ComponentProps["loaderData"]) {
  const api = getRenderApi();
  const client = useQueryClient();
  const [params, setSearch] = useSearchParams();
  const [selected, select] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const task = useDiscussionTask(chatError);
  const refresh = useCallback(() => { void client.invalidateQueries({ queryKey: chatKey(accountId) }); }, [client, accountId]);
  useChatLive(accountId, refresh);
  const query = useQuery({ ...inboxQuery(api, accountId), initialData: inbox });
  useEffect(() => {
    if (query.error instanceof ApiError && [401, 403].includes(query.error.status))
      void refreshMe(client, api).catch(() => {});
  }, [query.error, client, api]);

  const contact = params.get("contact");
  const chart = params.get("chart");
  const recipientId = contact && contact !== publicId && isPublicUserId(contact) ? contact : null;
  const chartId = chart && isPublicChartId(chart) ? chart : null;
  const threads = query.data.threads;
  const active = threads.find(thread => thread.id === selected);
  const recipientThread = recipientId && threads.find(thread => thread.peer.publicId === recipientId);
  const showCompose = !!recipientId && !active && !searching;
  const hasDetail = !!active || showCompose || searching;
  const back = () => {
    select(null);
    setSearching(false);
    if (contact || chart) setSearch({}, { replace: true });
  };
  const open = (threadId: string) => {
    if (contact || chart) setSearch({}, { replace: true });
    setSearching(false);
    select(threadId);
  };
  const startSearch = () => {
    select(null);
    if (contact || chart) setSearch({}, { replace: true });
    setSearching(true);
  };
  const chooseRecipient = (publicId: string) => {
    const thread = threads.find(item => item.peer.publicId === publicId);
    if (thread) {
      open(thread.id);
      return;
    }
    setSearching(false);
    setSearch({ contact: publicId }, { replace: true });
  };
  const changePreferences = async (policy: ChatRequestPolicy) => {
    if (await task.run(() => chatApi(api, accountId).preferences(policy))) refresh();
  };

  return <main className="space-y-5">
    <PageTitle>{m.chat_title()}</PageTitle>
    {query.isError ? <Alert role="alert" variant="destructive">
      {chatError(query.error)}{" "}
      <Button type="button" variant="link" onClick={refresh}>{m.chat_reload()}</Button>
    </Alert> : <div className="grid items-start gap-4 md:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)]">
      <section aria-label={m.chat_conversations()} className={hasDetail ? "hidden min-w-0 md:block" : "min-w-0"}>
        <div className="community-panel space-y-3">
          <label className="grid gap-1 text-base font-medium">{m.chat_receive_requests()}
            <Select className="min-h-11 rounded border bg-background px-2" disabled={task.pending}
              value={query.data.requestPolicy ?? (query.data.enabled ? "all" : "off")}
              onChange={event => {
                const policy = event.target.value;
                if (policy === "all" || policy === "mutual" || policy === "off") void changePreferences(policy);
              }}>
              <option value="all">{m.chat_policy_all()}</option>
              <option value="mutual">{m.chat_policy_mutual()}</option>
              <option value="off">{m.chat_policy_off()}</option>
            </Select>
          </label>
          <p className="text-base text-muted-foreground">{m.chat_policy_hint()}</p>
          {task.feedback}
          <h2 className="community-section-title">{m.chat_conversations()}</h2>
          <Button type="button" variant="outline" className="min-h-11 w-full" onClick={startSearch}>
            {m.chat_new_message()}
          </Button>
          {threads.length ? <ul className="space-y-1">
            {threads.map(thread => <li key={thread.id}>
              <Button type="button" variant={active?.id === thread.id ? "secondary" : "ghost"} onClick={() => open(thread.id)}
                aria-current={active?.id === thread.id ? "true" : undefined} className="min-h-11 w-full justify-start whitespace-normal text-start">
                <span className="min-w-0 break-words">
                  <span className="block">{thread.peer.name}</span>
                  <span className="block text-base text-muted-foreground">
                    {threadStatus(thread)}{thread.unread ? ` · ${m.discussion_unread()}` : ""}
                  </span>
                </span>
              </Button>
            </li>)}
          </ul> : <p className="text-base text-muted-foreground">{m.chat_empty()}</p>}
        </div>
      </section>
      {searching ? <RecipientPicker accountId={accountId} onChoose={chooseRecipient} onBack={back} />
        : active ? <Thread key={active.id} thread={active} accountId={accountId} onBack={back} onChange={refresh} />
        : showCompose ? <section className="community-panel space-y-4" aria-label={chartId ? m.chat_contact_publisher() : m.chat_new_message()}>
          <Button type="button" variant="ghost" className="min-h-11 md:hidden" onClick={back}>{m.chat_back()}</Button>
          {recipientThread ? <Button type="button" onClick={() => open(recipientThread.id)}>{m.chat_open_conversation()}</Button>
            : <RequestComposer recipientId={recipientId} chartId={chartId} accountId={accountId} onBack={back}
              onSent={thread => { open(thread.id); refresh(); }} />}
        </section> : <p className="community-panel hidden text-base text-muted-foreground md:block">{m.chat_select_conversation()}</p>}
    </div>}
  </main>;
}

function RecipientPicker({ accountId, onChoose, onBack }: {
  accountId: string;
  onChoose: (publicId: string) => void;
  onBack: () => void;
}) {
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const inputId = useId();
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const api = getRenderApi();
  const results = useQuery({
    queryKey: ["me", "chat-recipients", accountId, term],
    queryFn: ({ signal }) => chatApi(api, accountId).recipients(term, signal),
    enabled: !!term,
    retry: false,
    gcTime: 0,
  });
  const query = text.trim();

  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);

  return <section className="community-panel space-y-4" aria-label={m.chat_new_message()}>
    <Button type="button" variant="ghost" className="min-h-11" onClick={onBack}>{m.chat_back()}</Button>
    <h2 className="community-section-title">{m.chat_new_message()}</h2>
    <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      if (isChatRecipientQuery(query)) setTerm(query);
    }}>
      <label className="block text-base font-semibold" htmlFor={inputId}>{m.chat_search_recipient()}</label>
      <p id={hintId} className="text-base text-muted-foreground">{m.chat_search_recipient_hint()}</p>
      <div className="flex flex-wrap gap-2">
        <Input id={inputId} ref={input} type="search" className="min-w-0 flex-1"
          aria-describedby={hintId} maxLength={CHAT_RECIPIENT_QUERY_MAX * 2} value={text} onChange={event => {
            setText(event.target.value);
            setTerm("");
          }} />
        <Button type="submit" className="min-h-11" disabled={!isChatRecipientQuery(query)}>{m.chat_search_submit()}</Button>
      </div>
    </form>
    {term && results.isPending ? <p role="status" className="text-base text-muted-foreground">{m.chat_searching_recipients()}</p> : null}
    {term && results.isError ? <Alert role="alert" variant="destructive">
      {chatError(results.error)}{" "}
      <Button type="button" variant="link" onClick={() => { void results.refetch(); }}>{m.chat_reload()}</Button>
    </Alert> : null}
    {results.data?.recipients.length ? <ul className="space-y-1">
      {results.data.recipients.map(recipient => <li key={recipient.publicId}>
        <Button type="button" variant="ghost" className="min-h-11 w-full justify-start whitespace-normal text-start"
          onClick={() => onChoose(recipient.publicId)}>
          <span className="break-words">{recipient.name}</span>
          <span className="text-base text-muted-foreground">{m.user_page_id({ id: recipient.publicId })}</span>
        </Button>
      </li>)}
    </ul> : term && results.isSuccess ? <p role="status" className="text-base text-muted-foreground">{m.chat_no_recipients()}</p> : null}
  </section>;
}

function RequestComposer({ recipientId, chartId, accountId, onBack, onSent }: {
  recipientId: string; chartId: string | null; accountId: string; onBack: () => void; onSent: (thread: ChatThread) => void;
}) {
  const [text, setText] = useState("");
  const textId = useId();
  const api = getRenderApi();
  const { data: profile } = useQuery(userQuery(api, recipientId));
  const policy = profile?.status === "active" ? profile.chatRequestPolicy : undefined;
  const eligibility = useQuery({
    queryKey: ["me", "chat-recipient-eligibility", accountId, recipientId, policy],
    queryFn: ({ signal }) => chatApi(api, accountId).recipients(recipientId, signal),
    enabled: policy === "all" || policy === "mutual",
    retry: false,
    gcTime: 0,
  });
  const checking = (policy === "all" || policy === "mutual") && eligibility.isPending;
  const unavailable = policy === "off" || profile?.status === "pending_deletion" || !!eligibility.data && !eligibility.data.recipients.length;
  const task = useDiscussionTask(chatError);
  const client = useQueryClient();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (checking || unavailable || eligibility.isError || !usable(text, CHAT_REQUEST_MAX)) return;
    let created: ChatThread | undefined;
    const sent = await task.run(async () => {
      created = (await chatApi(api, accountId).request(recipientId, chartId, text.trim())).thread;
    });
    if (!sent || !created) return;
    const thread = created;
    client.setQueryData(inboxQuery(api, accountId).queryKey, inbox => inbox && ({
      ...inbox, threads: [thread, ...inbox.threads.filter(row => row.id !== thread.id)],
    }));
    onSent(thread);
  }

  return <>
    <h2 className="community-section-title break-words">{profile?.status === "active"
      ? m.chat_request_to({ name: profile.name }) : chartId ? m.chat_contact_publisher() : m.chat_new_message()}</h2>
    {chartId ? <Link className="community-inline-action" to={localizeHref(`/charts/${chartId}`)}>{m.chat_view_chart()}</Link> : null}
    {checking ? <p role="status" className="text-base text-muted-foreground">{m.chat_loading()}</p> : null}
    {unavailable ? <p role="status" className="text-base text-muted-foreground">{m.chat_recipient_unavailable()}</p> : null}
    {eligibility.isError ? <Alert variant="destructive">{chatError(eligibility.error)}<Button type="button" variant="link" onClick={() => void eligibility.refetch()}>{m.chat_reload()}</Button></Alert> : null}
    {unavailable ? <Button type="button" variant="outline" onClick={onBack}>{m.dash_cancel()}</Button> : <>
    <p className="text-base text-muted-foreground">{m.chat_request_hint()}</p>
    <form className="space-y-3" onSubmit={event => { void submit(event); }}>
      <label className="block text-base font-semibold" htmlFor={textId}>{m.chat_request_label()}</label>
      <Textarea id={textId} className="w-full" value={text} disabled={task.pending} onChange={event => setText(event.target.value)} />
      {task.feedback}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={task.pending || checking || eligibility.isError || !usable(text, CHAT_REQUEST_MAX)}>{m.chat_send_request()}</Button>
        <Button type="button" variant="outline" disabled={task.pending} onClick={onBack}>{m.dash_cancel()}</Button>
      </div>
    </form>
    </>}
  </>;
}

function Thread({ thread, accountId, onBack, onChange }: {
  thread: ChatThread; accountId: string; onBack: () => void; onChange: () => void;
}) {
  const api = getRenderApi();
  const task = useDiscussionTask(chatError);
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [blockOpen, setBlockOpen] = useState(false);
  const [report, setReport] = useState<{ sequence: number; text: string } | null>(null);
  const [reason, setReason] = useState("");
  const [reported, setReported] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const clientId = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const textId = useId();
  const reasonId = useId();
  const accepted = thread.status === "accepted";
  const messagesQuery = useInfiniteQuery(threadMessagesQuery(api, accountId, thread.id, accepted));
  const pages = messagesQuery.isError ? undefined : messagesQuery.data?.pages;
  const messages = pages ? [...pages].reverse().flatMap(page => page.messages) : [];
  const lastVisible = accepted ? pages?.[0].messages.at(-1)?.sequence ?? 0 : thread.lastSequence;

  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const pane = history.current;
    if (pane && atBottom && lastVisible) pane.scrollTop = pane.scrollHeight;
  }, [atBottom, lastVisible]);
  useEffect(() => {
    if (!thread.unread || !lastVisible || !atBottom) return;
    const controller = new AbortController();
    function markVisible() {
      if (document.visibilityState === "hidden") return;
      void chatApi(api, accountId).read(thread.id, lastVisible, controller.signal).then(() => {
        if (!controller.signal.aborted) void client.invalidateQueries({ queryKey: inboxQuery(api, accountId).queryKey });
      }).catch(() => {});
    }
    markVisible();
    document.addEventListener("visibilitychange", markVisible);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", markVisible);
    };
  }, [accountId, api, atBottom, client, lastVisible, thread.id, thread.unread]);

  async function mutate(action: () => Promise<unknown>): Promise<boolean> {
    if (!await task.run(action)) return false;
    onChange();
    return true;
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!usable(text, CHAT_MESSAGE_MAX)) return;
    clientId.current ??= crypto.randomUUID();
    if (await mutate(() => chatApi(api, accountId).send(thread.id, clientId.current!, text.trim()))) {
      clientId.current = null;
      setText("");
      setAtBottom(true);
    }
  }

  function startReport(sequence: number, body: string) {
    setReported(false);
    setReason("");
    setReport({ sequence, text: body });
  }

  async function submitReport() {
    if (!report || !usable(reason, CHAT_REPORT_REASON_MAX)) return;
    if (await task.run(() => chatApi(api, accountId).report(thread.id, report.sequence, reason.trim()))) {
      setReport(null);
      setReason("");
      setReported(true);
    }
  }

  return <section className="community-panel min-w-0 space-y-4">
    <Button type="button" variant="ghost" className="min-h-11 md:hidden" onClick={onBack}>{m.chat_back()}</Button>
    <header className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 ref={heading} tabIndex={-1} className="community-section-title min-w-0 break-words">{thread.peer.name}</h2>
      {thread.status !== "closed" ? <Button type="button" variant="ghost" onClick={() => setBlockOpen(true)} disabled={task.pending}>{m.chat_block()}</Button> : null}
    </header>
    {thread.chartPublicId ? <Link className="community-inline-action" to={localizeHref(`/charts/${thread.chartPublicId}`)}>{m.chat_view_chart()}</Link> : null}
    {thread.status === "pending" ? <div className="space-y-3">
      <p className="text-base font-semibold">{threadStatus(thread)}</p>
      {thread.requestText ? <>
        <p className="whitespace-pre-wrap break-words text-base">{thread.requestText}</p>
        <ProfileObservationDetails observation={thread.requestObservation} />
      </> : null}
      {!thread.initiatedByMe ? <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={task.pending} onClick={() => void mutate(() => chatApi(api, accountId).accept(thread.id))}>{m.chat_accept()}</Button>
        <Button type="button" variant="outline" disabled={task.pending} onClick={() => void mutate(() => chatApi(api, accountId).reject(thread.id))}>{m.chat_reject()}</Button>
        {thread.requestText && thread.lastSequence > 0 ? <Button type="button" variant="ghost" disabled={task.pending}
          onClick={() => startReport(thread.lastSequence, thread.requestText ?? "")}>{m.chat_report()}</Button> : null}
      </div> : null}
    </div> : null}
    {accepted ? <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to focus the scrollable history. */}
      <div ref={history} role="region" aria-label={m.chat_history()} tabIndex={0}
        className="min-h-32 max-h-[52dvh] space-y-3 overflow-y-auto px-1"
        onScroll={event => {
          const pane = event.currentTarget;
          setAtBottom(pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 8);
        }}>
        {messagesQuery.hasNextPage ? <Button type="button" variant="outline" disabled={messagesQuery.isFetchingNextPage}
          onClick={() => void messagesQuery.fetchNextPage()}>{m.chat_load_older()}</Button> : null}
        {messagesQuery.isPending ? <>
          <p role="status" className="sr-only">{m.chat_loading()}</p>
          <div aria-hidden="true" className="flex flex-col gap-2 py-2">
            <Skeleton className="h-7 w-3/5 max-w-72" />
            <Skeleton className="h-8 w-1/2 max-w-56 self-end" />
            <Skeleton className="h-7 w-2/5 max-w-48" />
          </div>
        </> : null}
        {messagesQuery.isError ? <Alert role="alert" variant="destructive">{chatError(messagesQuery.error)}{" "}
          <Button type="button" variant="link" onClick={() => void messagesQuery.refetch()}>{m.chat_reload()}</Button>
        </Alert> : null}
        <ol className="flex flex-col gap-3">
          {messages.map(message => <li key={message.sequence} className={message.authoredByMe ? "max-w-[85%] self-end" : "max-w-[85%] self-start"}>
            <article className={message.authoredByMe ? "rounded-lg bg-primary/10 p-3" : "rounded-lg bg-muted p-3"}>
              <p className="whitespace-pre-wrap break-words text-base">{message.text}</p>
              <div className="flex flex-wrap items-baseline gap-2">
                <LocalTime className="text-base text-muted-foreground" value={message.createdAt} />
                {!message.authoredByMe ? <Button type="button" variant="link" size="sm" onClick={() => startReport(message.sequence, message.text)}>{m.chat_report()}</Button> : null}
              </div>
              <ProfileObservationDetails observation={message.profileObservation} />
            </article>
          </li>)}
        </ol>
      </div>
      {!messagesQuery.isError ? <form className="space-y-2 border-t pt-3" onSubmit={event => { void send(event); }}>
        <label className="block text-base font-semibold" htmlFor={textId}>{m.chat_message_label()}</label>
        <Textarea id={textId} className="w-full" rows={3} value={text} disabled={task.pending}
          onChange={event => { clientId.current = null; setText(event.target.value); }} />
        <Button type="submit" disabled={task.pending || !usable(text, CHAT_MESSAGE_MAX)}>{m.chat_send()}</Button>
      </form> : null}
    </> : thread.status === "closed" ? <p className="text-base text-muted-foreground">{m.chat_closed()}</p> : null}
    {!report && !blockOpen ? task.feedback : null}
    {reported ? <p role="status" className="text-base">{m.chat_report_sent()}</p> : null}
    <ConfirmationDialog open={blockOpen} onOpenChange={setBlockOpen} title={m.chat_block()} description={m.chat_block_hint()}
      confirmLabel={m.chat_block()} cancelLabel={m.dash_cancel()} pending={task.pending}
      fallbackFocus={() => heading.current}
      onConfirm={async () => { if (await mutate(() => chatApi(api, accountId).block(thread.id))) setBlockOpen(false); }}>
      {task.feedback}
    </ConfirmationDialog>
    <ConfirmationDialog open={!!report} onOpenChange={open => { if (!open) setReport(null); }} title={m.chat_report()}
      description={m.chat_report_hint()} confirmLabel={m.chat_report_submit()} cancelLabel={m.dash_cancel()}
      destructive={false} pending={task.pending} confirmDisabled={!usable(reason, CHAT_REPORT_REASON_MAX)}
      fallbackFocus={() => heading.current} onConfirm={() => void submitReport()}>
      {report ? <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3 text-base">{report.text}</blockquote> : null}
      <label className="block text-base font-semibold" htmlFor={reasonId}>{m.chat_report_reason()}</label>
      <Textarea id={reasonId} className="w-full" value={reason} disabled={task.pending} onChange={event => setReason(event.target.value)} />
      {task.feedback}
    </ConfirmationDialog>
  </section>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <ErrorCard error={error} />; }

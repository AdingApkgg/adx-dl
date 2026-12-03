import { type InfiniteData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { data, Link, redirect } from "react-router";

import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { Textarea } from "@/client/components/ui/textarea";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import { ROOM_MESSAGE_MAX, type RoomMessage, type RoomMessagesPage } from "@/shared/room";
import { apiContext, queryClientContext } from "@/shared/router-context";

import { Avatar } from "../components/avatar";
import { PrivateDiscussionGuard, useDiscussionTask, useDiscussionUser } from "../components/discussion-ui";
import { ErrorCard } from "../components/error-card";
import { PageTitle } from "../components/page-title";
import { ProfileObservationDetails } from "../components/profile-observation-details";
import { accountErrorRedirect } from "../lib/account-errors";
import { getRenderApi } from "../lib/browser";
import { useRoomLive } from "../lib/chat-live";
import { LocalTime } from "../components/local-time";
import { loginHref } from "../lib/require-user";
import { meQuery, refreshMe } from "../queries/me";
import { roomApi, roomMessagesKey, roomMessagesQuery } from "../queries/room";
import type { Route } from "./+types/room";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export function headers() { return privateHeaders; }
export function shouldRevalidate() { return true; }
export function meta() {
  return [{ title: `${m.room_title()} · ${m.site_name()}` }, { name: "robots", content: "noindex, nofollow" }];
}

type RoomLoaderData = { accountId: null; page: null } | { accountId: string; page: RoomMessagesPage };

export async function loader({ context, request }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const url = new URL(request.url);
  try {
    const me = await context.get(queryClientContext).query(meQuery(api));
    if (!me) return data<RoomLoaderData>({ accountId: null, page: null }, { headers: privateHeaders });
    if (me.status !== "active") throw redirect(localizeHref("/account-deletion"), { headers: privateHeaders });
    const page = await roomApi(api, me.id).messages(null, request.signal);
    return data<RoomLoaderData>({ page, accountId: me.id }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof Response) throw error;
    const next = accountErrorRedirect(error, url.pathname + url.search);
    if (next) throw redirect(next, { headers: privateHeaders });
    throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: privateHeaders });
  }
}

export default function Room({ loaderData }: Route.ComponentProps) {
  if (loaderData.accountId === null) return <main className="mx-auto w-full max-w-4xl space-y-5">
    <PageTitle description={m.room_hint()}>{m.room_title()}</PageTitle>
    <div className="community-panel space-y-3">
      <p>{m.room_sign_in()}</p>
      <Button asChild className="min-h-11"><Link to={loginHref(localizeHref("/room"))}>{m.nav_sign_in()}</Link></Button>
    </div>
  </main>;
  return <PrivateDiscussionGuard userId={loaderData.accountId}>
    <RoomContent key={loaderData.accountId} accountId={loaderData.accountId} page={loaderData.page} />
  </PrivateDiscussionGuard>;
}

function roomError(error: unknown) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 429) return m.chat_rate_limited();
  if (status === 400) return m.chat_invalid();
  if (status === 403 || status === 404) return m.discussion_unavailable();
  return m.chat_retry();
}

function RoomContent({ accountId, page }: { accountId: string; page: RoomMessagesPage }) {
  const me = useDiscussionUser();
  const client = useQueryClient();
  const api = getRenderApi();
  const query = useInfiniteQuery({
    ...roomMessagesQuery(api, accountId),
    initialData: { pages: [page], pageParams: [null] },
  });
  const refreshState = useRef({ requested: false, running: false });
  const refresh = useCallback(() => {
    const queue = refreshState.current;
    queue.requested = true;
    if (queue.running) return;
    queue.running = true;
    void (async () => {
      const filters = { queryKey: roomMessagesKey(accountId), exact: true };
      try {
        while (queue.requested) {
          queue.requested = false;
          // If the request shares an in-flight read, make one more to catch the signal after it.
          const alreadyFetching = client.isFetching(filters) > 0;
          await client.invalidateQueries(filters, { cancelRefetch: false });
          if (alreadyFetching) queue.requested = true;
        }
      } finally { queue.running = false; }
    })();
  }, [accountId, client]);
  const live = useRoomLive(accountId, refresh);
  const denied = query.error instanceof ApiError && [401, 403].includes(query.error.status);
  useEffect(() => {
    if (denied) void refreshMe(client, api).catch(() => {});
  }, [api, client, denied]);

  const [deleteSequence, setDeleteSequence] = useState<number | null>(null);
  const [text, setText] = useState("");
  const clientId = useRef<string | null>(null);
  const followingLatest = useRef(true);
  const history = useRef<HTMLDivElement>(null);
  const textId = useId();
  const sendTask = useDiscussionTask(roomError);
  const messages = denied ? [] : [...query.data.pages].reverse().flatMap(page => page.messages);
  const newest = messages.at(-1)?.sequence;
  useEffect(() => {
    if (followingLatest.current && history.current && newest) history.current.scrollTop = history.current.scrollHeight;
  }, [newest]);

  const trimmed = text.trim();
  const length = [...trimmed].length;
  const valid = length > 0 && length <= ROOM_MESSAGE_MAX;
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!valid || denied) return;
    clientId.current ??= crypto.randomUUID();
    const id = clientId.current;
    if (await sendTask.run(() => roomApi(api, accountId).send(id, trimmed))) {
      clientId.current = null;
      followingLatest.current = true;
      setText("");
      refresh();
    }
  }

  async function removeFromHistory(sequence: number) {
    const queryKey = roomMessagesKey(accountId);
    await client.cancelQueries({ queryKey, exact: true });
    client.setQueryData<InfiniteData<RoomMessagesPage, number | null>>(queryKey, current => current && ({
      ...current,
      pages: current.pages.map(page => ({ ...page, messages: page.messages.filter(row => row.sequence !== sequence) })),
    }));
    refresh();
  }

  return <main className="mx-auto w-full max-w-4xl space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <PageTitle description={m.room_hint()}>{m.room_title()}</PageTitle>
      <p role="status" className="text-sm text-muted-foreground">{live && !denied ? m.room_live() : m.room_reconnecting()}</p>
    </div>
    {query.isError ? <Alert role="alert" variant="destructive">
      {roomError(query.error)} <Button type="button" variant="link" onClick={refresh}>{m.chat_reload()}</Button>
    </Alert> : null}
    {!denied ? <section className="community-panel min-w-0 space-y-4">
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: The message viewport is scrollable. */}
      <div ref={history} role="region" aria-label={m.room_messages()} tabIndex={0}
        className="max-h-[min(56dvh,38rem)] min-h-32 space-y-3 overflow-y-auto px-1"
        onScroll={event => {
          const pane = event.currentTarget;
          followingLatest.current = pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 8;
        }}>
        {query.hasNextPage ? <Button type="button" variant="outline" className="min-h-11" disabled={query.isFetching}
          onClick={() => { followingLatest.current = false; void query.fetchNextPage({ cancelRefetch: false }); }}>
          {m.room_load_older()}
        </Button> : null}
        {messages.length ? <ol className="space-y-2">
          {messages.map(message => <RoomMessageRow key={message.sequence} message={message}
            onDelete={message.authoredByMe || me?.isAdmin ? () => setDeleteSequence(message.sequence) : undefined} />)}
        </ol> : !query.isError ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">{m.room_empty()}</p> : null}
      </div>
      <form className="space-y-2 border-t pt-3" onSubmit={event => { void send(event); }}>
        <label className="block text-sm font-semibold" htmlFor={textId}>{m.room_message_label()}</label>
        <Textarea id={textId} className="w-full" rows={2} maxLength={ROOM_MESSAGE_MAX * 2} value={text} disabled={sendTask.pending}
          onChange={event => { clientId.current = null; setText(event.target.value); }} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs tabular-nums text-muted-foreground">{length}/{ROOM_MESSAGE_MAX}</span>
          <Button type="submit" className="min-h-11" disabled={sendTask.pending || !valid}>{m.room_send()}</Button>
        </div>
        {sendTask.feedback}
      </form>
      {deleteSequence !== null ? <DeleteMessage key={deleteSequence} accountId={accountId} sequence={deleteSequence}
        onClose={() => setDeleteSequence(null)} onRemoved={removeFromHistory} fallbackFocus={() => history.current} /> : null}
    </section> : null}
  </main>;
}

function RoomMessageRow({ message, onDelete }: { message: RoomMessage; onDelete?: () => void }) {
  const { sender } = message;
  return <li><article className={`flex min-w-0 items-start gap-3 rounded-lg p-3 ${message.authoredByMe ? "bg-primary/10" : "bg-muted"}`}>
    <Avatar id={sender.publicId} image={sender.image} name={sender.name} size={32} />
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Link className="break-words text-sm font-semibold underline-offset-2 hover:underline" to={localizeHref(`/u/${sender.publicId}`)}>{sender.name}</Link>
        <LocalTime className="text-xs text-muted-foreground" value={message.createdAt} />
      </div>
      <ProfileObservationDetails observation={message.profileObservation} />
      <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{message.text}</p>
    </div>
    {onDelete ? <Button type="button" variant="ghost" size="sm" className="min-h-11 shrink-0" onClick={onDelete}>{m.room_delete()}</Button> : null}
  </article></li>;
}

function DeleteMessage({ accountId, sequence, onClose, onRemoved, fallbackFocus }: {
  accountId: string; sequence: number; onClose: () => void; onRemoved: (sequence: number) => Promise<void>;
  fallbackFocus: () => HTMLDivElement | null;
}) {
  const task = useDiscussionTask(roomError);
  async function confirm() {
    const removed = await task.run(async () => {
      await roomApi(getRenderApi(), accountId).remove(sequence);
      await onRemoved(sequence);
    });
    if (removed) onClose();
  }
  return <ConfirmationDialog open onOpenChange={open => { if (!open) onClose(); }}
    title={m.room_delete()} description={m.room_delete_confirm()} confirmLabel={m.room_delete()} cancelLabel={m.dash_cancel()}
    pending={task.pending} onConfirm={() => { void confirm(); }} fallbackFocus={fallbackFocus}>
    {task.feedback}
  </ConfirmationDialog>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <ErrorCard error={error} />; }

import { type InfiniteData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { data, Form, Link, redirect, useLocation } from "react-router";

import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { ChevronRightIcon, XIcon } from "@/client/components/ui/icons";
import { Input } from "@/client/components/ui/input";
import { Textarea } from "@/client/components/ui/textarea";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import { ROOM_MENTION_MAX, ROOM_MESSAGE_MAX, ROOM_SEQUENCE_MAX, type RoomIdentity, type RoomMessage, type RoomMessagesPage, type RoomQuote } from "@/shared/room";
import { apiContext, queryClientContext } from "@/shared/router-context";

import { Avatar } from "../components/avatar";
import { PrivateDiscussionGuard, useDiscussionTask, useDiscussionUser } from "../components/discussion-ui";
import { ErrorCard } from "../components/error-card";
import { PageTitle } from "../components/page-title";
import { ProfileObservationDetails } from "../components/profile-observation-details";
import { accountErrorRedirect } from "../lib/account-errors";
import { getRenderApi } from "../lib/browser";
import { useRoomLive } from "../lib/chat-live";
import { RoomMessageRow, RoomQuotePreview } from "../components/room-message";
import { loginHref } from "../lib/require-user";
import { meQuery, refreshMe } from "../queries/me";
import { roomApi, roomMessagesKey, roomMessagesQuery, type RoomView } from "../queries/room";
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

type RoomLoaderData = { accountId: null; page: null } | { accountId: string; page: RoomMessagesPage; view?: RoomView; missingAnchor?: boolean };

export async function loader({ context, request, url }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  try {
    const me = await context.get(queryClientContext).query(meQuery(api));
    if (!me) return data<RoomLoaderData>({ accountId: null, page: null }, { headers: privateHeaders });
    if (me.status !== "active") throw redirect(localizeHref("/account-deletion"), { headers: privateHeaders });
    const raw = url.searchParams.get("at"), anchor = raw && /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : 0;
    const q = url.searchParams.get("q")?.trim().slice(0, 80);
    const view: RoomView = anchor && anchor <= ROOM_SEQUENCE_MAX ? { around: anchor } : q ? { q } : {};
    const room = roomApi(api, me.id);
    try {
      const page = await room.messages(null, request.signal, view);
      return data<RoomLoaderData>({ page, accountId: me.id, view }, { headers: privateHeaders });
    } catch (error) {
      if (!view.around || !(error instanceof ApiError) || error.status !== 404) throw error;
      return data<RoomLoaderData>({ page: await room.messages(null, request.signal), accountId: me.id, missingAnchor: true }, { headers: privateHeaders });
    }
  } catch (error) {
    if (error instanceof Response) throw error;
    const next = accountErrorRedirect(error, url.pathname + url.search);
    if (next) throw redirect(next, { headers: privateHeaders });
    throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: privateHeaders });
  }
}

export default function Room({ loaderData }: Route.ComponentProps) {
  const location = useLocation();
  if (loaderData.accountId === null) return <main className="community-catalog-page community-catalog-workspace community-room-page">
    <header className="community-catalog-masthead"><div className="community-catalog-heading">
      <PageTitle description={m.room_hint()}>{m.room_title()}</PageTitle>
    </div></header>
    <div className="community-panel space-y-3">
      <p>{m.room_sign_in()}</p>
      <Button asChild className="min-h-11"><Link to={loginHref(location.pathname + location.search + location.hash)}>{m.nav_sign_in()}</Link></Button>
    </div>
  </main>;
  return <PrivateDiscussionGuard userId={loaderData.accountId}>
    <RoomContent key={`${loaderData.accountId}/${loaderData.view?.around ?? ""}/${loaderData.view?.q ?? ""}`}
      accountId={loaderData.accountId} page={loaderData.page} view={loaderData.view} missingAnchor={loaderData.missingAnchor} />
  </PrivateDiscussionGuard>;
}

function roomError(error: unknown) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 429) return m.chat_rate_limited();
  if (status === 409) return m.room_conflict();
  if (status === 400) return m.chat_invalid();
  if (status === 403 || status === 404) return m.discussion_unavailable();
  return m.chat_retry();
}

function RoomContent({ accountId, page, view, missingAnchor }: {
  accountId: string; page: RoomMessagesPage; view?: RoomView; missingAnchor?: boolean;
}) {
  const me = useDiscussionUser();
  const client = useQueryClient();
  const api = getRenderApi();
  const query = useInfiniteQuery({
    ...roomMessagesQuery(api, accountId, view),
    initialData: { pages: [page], pageParams: [null] },
  });
  const refreshState = useRef({ requested: false, running: false });
  const refresh = useCallback(() => {
    const queue = refreshState.current;
    queue.requested = true;
    if (queue.running) return;
    queue.running = true;
    void (async () => {
      const filters = { queryKey: roomMessagesKey(accountId, view), exact: true };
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
  }, [accountId, client, view]);
  const onLiveChange = useCallback(() => {
    refresh();
    void client.invalidateQueries({ queryKey: ["me", "notifications", "count", accountId] }, { cancelRefetch: false });
  }, [accountId, client, refresh]);
  const live = useRoomLive(accountId, onLiveChange);
  const denied = query.error instanceof ApiError && [401, 403].includes(query.error.status);
  useEffect(() => {
    if (denied) void refreshMe(client, api).catch(() => {});
  }, [api, client, denied]);

  const [deleteSequence, setDeleteSequence] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<RoomQuote | null>(null);
  const [mentions, setMentions] = useState<RoomIdentity[]>([]);
  const [pickingMention, setPickingMention] = useState(false);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const typedMention = useRef(false);
  const clientId = useRef<string | null>(null);
  const followingLatest = useRef(!view?.around && !view?.q);
  const history = useRef<HTMLDivElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const textId = useId();
  const sendTask = useDiscussionTask(roomError);
  const anchorMissing = !!view?.around && query.error instanceof ApiError && query.error.status === 404;
  const messages = denied || anchorMissing ? [] : [...query.data.pages].reverse().flatMap(page => page.messages);
  const newest = messages.at(-1)?.sequence;
  useEffect(() => {
    if (followingLatest.current && history.current && newest) history.current.scrollTop = history.current.scrollHeight;
  }, [newest]);

  useEffect(() => {
    const pane = history.current;
    if (!pane || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followingLatest.current) pane.scrollTop = pane.scrollHeight;
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [denied]);

  useEffect(() => {
    const page = workspace.current, viewport = window.visualViewport;
    if (!page || !viewport) return;
    function resize() {
      if (!page || !viewport) return;
      const keyboard = viewport.scale === 1 && window.innerHeight - viewport.height > 90;
      if (keyboard) page.style.setProperty("--community-room-viewport", `${Math.round(viewport.height)}px`);
      else page.style.removeProperty("--community-room-viewport");
      page.toggleAttribute("data-keyboard-open", keyboard);
    }
    viewport.addEventListener("resize", resize);
    window.addEventListener("resize", resize);
    resize();
    return () => {
      viewport.removeEventListener("resize", resize);
      window.removeEventListener("resize", resize);
    };
  }, []);

  useEffect(() => {
    if (!view?.around) return;
    const frame = requestAnimationFrame(() => {
      const anchor = document.getElementById(`room-message-${view.around}`);
      anchor?.scrollIntoView?.({ block: "center" });
      anchor?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [view?.around]);

  function selectReply(message: RoomMessage) {
    clientId.current = null;
    setReply({ sequence: message.sequence, sender: message.sender, text: message.text });
    composer.current?.focus();
  }

  function addMention(person: RoomIdentity) {
    if (!mentions.some(item => item.publicId === person.publicId) && mentions.length < ROOM_MENTION_MAX) {
      clientId.current = null;
      setMentions([...mentions, person]);
      if (typedMention.current) setText(value => value.replace(/@$/u, ""));
    }
    typedMention.current = false;
    setPickingMention(false);
    composer.current?.focus();
  }

  const trimmed = text.trim();
  const length = [...trimmed].length;
  const valid = length > 0 && length <= ROOM_MESSAGE_MAX;
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!valid || denied) return;
    clientId.current ??= crypto.randomUUID();
    const id = clientId.current;
    if (await sendTask.run(() => roomApi(api, accountId).send({
      clientId: id, text: trimmed, replyTo: reply?.sequence,
      mentions: mentions.length ? mentions.map(person => person.publicId) : undefined,
    }))) {
      clientId.current = null;
      followingLatest.current = !view?.around && !view?.q;
      setAwayFromLatest(false);
      setText("");
      setReply(null);
      setMentions([]);
      refresh();
    }
  }

  async function removeFromHistory(sequence: number) {
    const queryKey = roomMessagesKey(accountId, view);
    await client.cancelQueries({ queryKey, exact: true });
    if (reply?.sequence === sequence) {
      clientId.current = null;
      setReply(null);
    }
    client.setQueryData<InfiniteData<RoomMessagesPage, number | null>>(queryKey, current => current && ({
      ...current,
      pages: current.pages.map(page => ({ ...page, messages: page.messages.filter(row => row.sequence !== sequence).map(row =>
        row.replyTo?.sequence === sequence ? { ...row, replyTo: { sequence, sender: null, text: null } } : row) })),
    }));
    refresh();
  }

  return <main ref={workspace} className="community-catalog-page community-catalog-workspace community-room-page">
    <header className="community-catalog-masthead community-room-masthead">
      <div className="community-catalog-heading">
        <PageTitle description={m.room_hint()}>{m.room_title()}</PageTitle>
        <p role="status" className={`community-status${live && !denied ? " is-accent" : ""}`}>{live && !denied ? m.room_live() : m.room_reconnecting()}</p>
      </div>
    </header>
    {query.isError ? <Alert role="alert" variant="destructive">
      {roomError(query.error)} <Button type="button" variant="link" onClick={refresh}>{m.chat_reload()}</Button>
    </Alert> : null}
    {!denied ? <section className="community-room-panel">
      <details className="community-room-search" open={Boolean(view?.q) || undefined}>
        <summary><ChevronRightIcon className="community-disclosure-chevron" size={12} aria-hidden="true" />{m.room_search()}</summary>
        <Form className="community-room-search-form" action={localizeHref("/room")} method="get">
          <Input type="search" name="q" aria-label={m.room_search()} defaultValue={view?.q ?? ""} maxLength={80} className="min-h-11" />
          <Button type="submit" variant="outline" className="min-h-11">{m.room_search_action()}</Button>
        </Form>
      </details>
      {view?.q || view?.around ? <Button asChild variant="outline" className="community-room-return"><Link to={localizeHref("/room")}>{m.room_latest()}</Link></Button> : null}
      {missingAnchor || anchorMissing ? <p role="status" className="text-base text-muted-foreground">{m.room_quote_unavailable()}</p> : null}
      <div className="community-room-stream">
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: The message viewport is scrollable. */}
        <div ref={history} role="region" aria-label={m.room_messages()} tabIndex={0}
          className="community-room-history"
          onScroll={event => {
            const pane = event.currentTarget;
            if (view?.around || view?.q) return;
            followingLatest.current = pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 8;
            setAwayFromLatest(!followingLatest.current);
          }}>
          {query.hasNextPage ? <Button type="button" variant="outline" className="min-h-11" disabled={query.isFetching}
            onClick={() => {
              followingLatest.current = false;
              const pane = history.current, height = pane?.scrollHeight ?? 0, top = pane?.scrollTop ?? 0;
              void query.fetchNextPage({ cancelRefetch: false }).then(() => requestAnimationFrame(() => {
                if (pane && pane === history.current) pane.scrollTop = top + pane.scrollHeight - height;
              }));
            }}>
            {m.room_load_older()}
          </Button> : null}
          {messages.length ? <ol className="community-room-messages">
            {messages.map(message => <RoomMessageRow key={message.sequence} message={message} active={message.sequence === view?.around}
              onReply={() => selectReply(message)} onMention={message.authoredByMe ? undefined : () => addMention(message.sender)}
              onEdit={async (body, revision) => { await roomApi(api, accountId).edit(message.sequence, revision, body); refresh(); }}
              onReaction={async (emoji, enabled) => { await roomApi(api, accountId).react(message.sequence, emoji, enabled); refresh(); }}
              error={roomError} onDelete={message.authoredByMe || me?.isAdmin ? () => setDeleteSequence(message.sequence) : undefined} />)}
          </ol> : !query.isError ? <p role="status" className="py-8 text-center text-base text-muted-foreground">{view?.q ? m.room_search_empty() : m.room_empty()}</p> : null}
        </div>
        {awayFromLatest ? <Button type="button" variant="secondary" className="community-room-jump" onClick={() => {
          followingLatest.current = true;
          if (history.current) history.current.scrollTop = history.current.scrollHeight;
          setAwayFromLatest(false);
        }}>{m.room_latest()}</Button> : null}
      </div>
      <form className="community-room-composer" aria-busy={sendTask.pending} onSubmit={event => { void send(event); }}>
        <label className="sr-only" htmlFor={textId}>{m.room_message_label()}</label>
        {reply ? <div className="community-room-reply-context"><RoomQuotePreview quote={reply} />
          <Button type="button" variant="ghost" size="sm" onClick={() => { clientId.current = null; setReply(null); composer.current?.focus(); }}>{m.room_cancel_reply()}</Button>
        </div> : null}
        {mentions.length ? <div className="flex flex-wrap gap-1">{mentions.map(person => <Button key={person.publicId} type="button" variant="outline" size="sm"
          onClick={() => { clientId.current = null; setMentions(mentions.filter(item => item.publicId !== person.publicId)); }}
          aria-label={m.room_remove_mention({ name: person.name })}>@{person.name} <XIcon aria-hidden="true" size={14} /></Button>)}</div> : null}
        {pickingMention ? <RoomMentionPicker accountId={accountId} onPick={addMention}
          onClose={() => { setPickingMention(false); composer.current?.focus(); }} /> : null}
        <div className="community-room-send-row">
          <Textarea ref={composer} id={textId} className="community-room-input" placeholder={m.room_message_label()} rows={2} maxLength={ROOM_MESSAGE_MAX * 2} value={text} readOnly={sendTask.pending}
            onKeyDown={event => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            onChange={event => {
              const value = event.target.value;
              clientId.current = null;
              setText(value);
              if (/(?:^|\s)@$/u.test(value) && mentions.length < ROOM_MENTION_MAX) {
                typedMention.current = true;
                setPickingMention(true);
              }
            }} />
          <Button type="submit" className="community-room-send min-h-11" disabled={sendTask.pending || !valid}>{m.room_send()}</Button>
        </div>
        <div className="community-room-compose-tools">
          <Button type="button" variant="ghost" size="sm" aria-expanded={pickingMention} disabled={mentions.length >= ROOM_MENTION_MAX || sendTask.pending}
            onClick={() => {
              typedMention.current = false;
              if (pickingMention) composer.current?.focus();
              setPickingMention(!pickingMention);
            }}>{m.room_mention_person()}</Button>
          <span className="text-base tabular-nums text-muted-foreground" title={m.discussion_markdown_hint()}>{length}/{ROOM_MESSAGE_MAX} <span aria-hidden="true">·</span> Markdown</span>
        </div>
        {sendTask.feedback}
      </form>
      {deleteSequence !== null ? <DeleteMessage key={deleteSequence} accountId={accountId} sequence={deleteSequence}
        onClose={() => setDeleteSequence(null)} onRemoved={removeFromHistory} fallbackFocus={() => history.current} /> : null}
    </section> : null}
  </main>;
}

function RoomMentionPicker({ accountId, onPick, onClose }: {
  accountId: string; onPick: (person: RoomIdentity) => void; onClose: () => void;
}) {
  const id = useId(), input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState(""), [search, setSearch] = useState("");
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(q.trim()), 200);
    return () => clearTimeout(timer);
  }, [q]);
  const people = useQuery({
    queryKey: ["room", "people", accountId, search], enabled: !!search, retry: false, staleTime: 0, gcTime: 0,
    queryFn: ({ signal }) => roomApi(getRenderApi(), accountId).people(search, signal),
  });
  return <section className="community-room-mention-picker space-y-2 rounded-lg border p-3" aria-labelledby={id}>
    <div className="flex flex-wrap items-center justify-between gap-2"><label id={id} className="text-base font-semibold" htmlFor={`${id}-search`}>{m.room_mention_search()}</label>
      <Button type="button" variant="ghost" size="sm" onClick={onClose}>{m.dash_cancel()}</Button></div>
    <Input id={`${id}-search`} ref={input} type="search" maxLength={80} value={q} onChange={event => setQ(event.target.value)}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }} />
    {search === q.trim() && people.isError ? <p role="alert">{roomError(people.error)}</p> : null}
    {search && search === q.trim() && people.data ? people.data.people.length ? <ul className="flex flex-wrap gap-2">
      {people.data.people.map(person => <li key={person.publicId}><Button type="button" variant="outline" size="sm"
        onClick={() => onPick(person)}>{person.name} · #{person.publicId}</Button></li>)}
    </ul> : <p role="status" className="text-base text-muted-foreground">{m.room_mention_empty()}</p> : null}
  </section>;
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

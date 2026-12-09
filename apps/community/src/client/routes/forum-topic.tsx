import {ShareChartButton} from "../components/share-chart-button";
import { Button } from "@/client/components/ui/button";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useRevalidator } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import type { DiscussionMessage } from "@/shared/discussions";
import { DiscussionComposer, DiscussionDraftBoundary, DiscussionIdentity, DiscussionMessageCard, DiscussionPager, DiscussionReportForm, DiscussionSignIn, loadDiscussion, useDiscussionTask, useDiscussionUser } from "../components/discussion-ui";
import { DiscussionTopicEditor } from "../components/discussion-topic-editor";
import { DiscussionBody } from "../components/markdown-body";
import { DiscussionError } from "../components/discussion-ui";
import { PageTitle, textLinkClass } from "../components/page-title";
import { EmptyState } from "../components/ui-states";
import { getBrowserApi } from "../lib/browser";
import { LocalTime } from "../components/local-time";
import { ProfileObservationDetails } from "../components/profile-observation-details";
import { discussionApi } from "../queries/discussions";
import type { Route } from "./+types/forum-topic";
export { headers, shouldRevalidate } from "../components/discussion-ui";
export function loader({ context, url, params }: Route.LoaderArgs) { return loadDiscussion(context, url, async api => { const [detail, boards] = await Promise.all([api.topic(params.id, url.searchParams.get("cursor") ?? undefined), api.boards()]); return { ...detail, boards: boards.items }; }); }
// Leave discussion content to the click. Router can still preload the route module.
export function clientLoader({ serverLoader }: Route.ClientLoaderArgs) { return serverLoader(); }
export function meta({ loaderData }: Route.MetaArgs) { return [{ title: `${loaderData?.page.topic.state === "visible" ? loaderData.page.topic.title : m.discussion_removed()} - ${m.site_name()}` }, { name: "robots", content: "noindex, nofollow" }]; }
export default function ForumTopicRoute(props: Route.ComponentProps) { return <DiscussionDraftBoundary><Topic key={props.loaderData.page.topic.publicId} {...props} /></DiscussionDraftBoundary>; }
function Topic({ loaderData }: Route.ComponentProps) {
  const { topic, replies, boards } = loaderData.page, me = useDiscussionUser(), task = useDiscussionTask(), location = useLocation(), revalidator = useRevalidator(), navigate = useNavigate();
  const replyEditor = useRef<HTMLElement>(null), replyTask = useDiscussionTask();
  const [editing, setEditing] = useState(new URLSearchParams(location.search).get("edit") === "1"), [removing, setRemoving] = useState(false), [replyTo, setReplyTo] = useState<DiscussionMessage | null>(null), [focus, setFocus] = useState<DiscussionMessage[]>([]), [focusFailure, setFocusFailure] = useState(false);
  const canRestore = me?.status === "active" && me.id === loaderData.userId && topic.canRestore === true;
  const writable = topic.state === "visible" && !topic.locked && !boards.find(board => board.id === topic.boardId)?.readOnly, mine = me?.status === "active" && topic.author?.id === me.id;
  const refresh = () => { setFocus([]); void revalidator.revalidate(); };
  useEffect(() => { let alive = true; setFocus([]); setFocusFailure(false); const id = location.hash.match(/^#message-([A-Za-z0-9_-]{1,100})$/)?.[1]; if (!id) return;
    discussionApi(getBrowserApi()).topicFocus(topic.publicId, id).then(result => { if (!alive) return; setFocus(result.messages); requestAnimationFrame(() => document.getElementById(`message-${result.focusId}`)?.focus()); }).catch(() => { if (alive) setFocusFailure(true); }); return () => { alive = false; };
  }, [topic.publicId, topic.revision, location.hash]);
  const messages = focus.length ? focus : replies.items;
  const canReply = me?.status === "active" && writable;
  function goToReply(message: DiscussionMessage | null = null) {
    setReplyTo(message);
    const section = replyEditor.current;
    if (!section) return;
    const input = section.querySelector<HTMLElement>('[contenteditable="true"]');
    (input ?? section).focus({ preventScroll: true });
    section.scrollIntoView({ block: "start" });
  }
  return <main className="community-catalog-page community-catalog-workspace community-topic-page"><Link to={localizeHref("/forum")} className={`${textLinkClass} community-topic-back`}>{m.discussion_forum()}</Link><header className="community-catalog-masthead community-topic-masthead"><div className="flex flex-wrap gap-2 text-base text-muted-foreground"><span>{boards.find(board=>board.id===topic.boardId)?.name}</span><span>#{topic.publicId}</span>{topic.locked?<span className="community-status">{m.discussion_locked()}</span>:null}</div><div className="community-catalog-heading"><PageTitle>{topic.state === "visible" ? topic.title : m.discussion_removed()}</PageTitle></div><div className="community-section-heading"><div className="flex flex-wrap items-center gap-3 text-base text-muted-foreground"><LocalTime value={topic.createdAt} />{topic.editedAt?<span>{m.discussion_edited()}</span>:null}<span>{m.discussion_reply_count({count:String(topic.replyCount)})}</span></div><div className="community-toolbar">{canReply ? <Button type="button" className="min-h-11" onClick={() => goToReply()}>{m.ui_forum_reply_action()}</Button> : null}<a className="community-inline-action" href="#topic-replies">{m.discussion_replies()}</a>{topic.state==="visible"?<ShareChartButton title={topic.title??""} resource="forum" label={m.discussion_share()} publicId={topic.publicId}/>:null}</div></div></header>
    {topic.state === "visible" ? <article aria-label={m.ui_forum_reading()} className="community-panel community-topic-body space-y-4"><DiscussionIdentity author={topic.author} /><ProfileObservationDetails observation={topic.profileObservation} /><DiscussionBody body={topic.body} format={topic.format} /><div className="community-topic-linked-charts grid gap-3 empty:hidden sm:grid-cols-3">{topic.linkedCharts.map((chart, index) => chart ? <Link key={chart.publicId} className="break-words underline" to={localizeHref(`/charts/${chart.publicId}`)}>{chart.title}<span className="block text-base text-muted-foreground">{chart.artist}</span></Link> : <p key={`missing-${index}`} role="status" className="community-public-unavailable">{m.discussion_link_unavailable()}</p>)}</div></article> : <p role="status" className="community-public-unavailable">{m.discussion_removed_hint()}</p>}
    <div className="community-topic-actions flex flex-wrap items-start gap-2">{me?.status === "active" && me.id === loaderData.userId ? <Button variant="outline" disabled={task.pending} aria-pressed={topic.subscribed} onClick={async () => { if (await task.run(() => discussionApi(getBrowserApi()).subscribe(topic.publicId, !topic.subscribed))) refresh(); }}>{topic.subscribed ? m.discussion_unsubscribe() : m.discussion_subscribe()}</Button> : null}{mine || canRestore ? <><Button variant="outline" disabled={!writable && !canRestore} onClick={() => setEditing(!editing)}>{canRestore ? m.discussion_restore() : m.discussion_edit()}</Button>{mine ? <Button variant="outline" onClick={() => setRemoving(!removing)}>{m.discussion_withdraw()}</Button> : null}</> : null}{me?.status === "active" && topic.state === "visible" ? <DiscussionReportForm targetType="forum_topic" targetId={topic.id} /> : null}</div>
    {editing && (mine || canRestore) ? <DiscussionTopicEditor topic={topic} boards={boards} onSave={input => task.run(async () => { await discussionApi(getBrowserApi()).editTopic(topic.publicId, { expectedRevision: input.expectedRevision!, title: input.title, body: input.body, format: input.format, chartIds: input.chartIds }); setEditing(false); refresh(); })} /> : null}
    {removing ? <section className="community-topic-withdraw space-y-3"><p>{m.discussion_withdraw_hint()}</p><Button variant="destructive" disabled={task.pending} onClick={async () => { if (await task.run(() => discussionApi(getBrowserApi()).deleteTopic(topic.publicId, topic.revision))) { setRemoving(false); void navigate(localizeHref("/me/discussions")); } }}>{m.discussion_withdraw()}</Button></section> : null}
    {task.feedback}<section id="topic-replies" aria-label={m.discussion_replies()} className="space-y-4"><div className="community-section-heading"><h2 className="community-section-title">{m.discussion_replies()}</h2>{canReply ? <Button type="button" variant="outline" className="min-h-11" onClick={() => goToReply()}>{m.ui_forum_reply_action()}</Button> : null}</div>{focusFailure ? <p role="alert" className="community-public-unavailable">{m.discussion_focus_unavailable()}</p> : null}{focus.length ? <div className="flex flex-wrap gap-3"><p>{m.discussion_focus_context()}</p><Button variant="outline" onClick={() => { setFocus([]); void navigate(location.pathname + location.search, { replace: true }); }}>{m.discussion_show_page()}</Button></div> : null}{messages.length ? messages.map(message => <DiscussionMessageCard key={`${me?.id ?? "anonymous"}/${message.id}`} message={message} targetType="forum_reply" editable={writable} onChanged={refresh} onReply={canReply ? () => goToReply(message) : undefined} />) : <EmptyState title={m.ui_forum_reply_empty()} />}<DiscussionPager nextCursor={replies.nextCursor} /></section>
    {me?.status === "active" ? writable ? <section ref={replyEditor} id="topic-reply-editor" aria-labelledby="topic-reply-heading" tabIndex={-1} className="community-composer community-topic-composer"><h2 id="topic-reply-heading" className="community-section-title">{m.ui_forum_reply_action()}</h2><p className="text-base text-muted-foreground">{m.ui_forum_reply_hint()}</p>{replyTo ? <div className="community-topic-reply-context"><span>{m.discussion_reply_to({ name: replyTo.author?.name ?? m.discussion_unavailable() })}</span><Button type="button" variant="ghost" className="min-h-11" onClick={() => goToReply()}>{m.dash_cancel()}</Button></div> : null}<DiscussionComposer editor="forum" key={me.id} requestScope={replyTo?.id ?? "root"} subscribe onSubmit={async (body, idempotencyKey, _anchor, subscribe, _feedback, format) => { const ok = await replyTask.run(() => discussionApi(getBrowserApi()).reply(topic.publicId, { body, format, idempotencyKey, subscribe, ...(replyTo ? { replyToId: replyTo.id } : {}) })); if (ok) { setReplyTo(null); refresh(); } return ok; }} />{replyTask.feedback}</section> : <p>{m.discussion_readonly()}</p> : <DiscussionSignIn />}
  </main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DiscussionError error={error} />; }

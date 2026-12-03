import { Select, Checkbox } from "@/client/components/ui/form-controls";
import { MotionGroup } from "../components/motion-ui";
import { Button } from "@/client/components/ui/button";
import { Suspense, useState } from "react";
import type { DiscussionBoard } from "@/shared/discussions";
import { Await, Form, Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { DiscussionPager, DiscussionTopicRow, loadDiscussion, queryParams } from "../components/discussion-ui";
import { DiscussionError } from "../components/discussion-ui";
import { PageTitle } from "../components/page-title";
import { makeBrowserLoaderContext } from "../lib/browser";
import { takePublicNavigation } from "../lib/public-prefetch";
import type { Route } from "./+types/forum";
export { headers, shouldRevalidate } from "../components/discussion-ui";
export function loader({ context, url, request }: Route.LoaderArgs) {
  return loadForum(context, url, request);
}

export function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
  const prefetchedBoards = takePublicNavigation("boards", request);
  return prefetchedBoards
    ? loadForum(makeBrowserLoaderContext(), new URL(request.url), request, prefetchedBoards)
    : serverLoader();
}

function loadForum(context: Route.LoaderArgs["context"], url: URL, request: Request, prefetchedBoards?: Promise<DiscussionBoard[] | undefined>) {
  return loadDiscussion(context, url, async api => {
    request.signal.throwIfAborted();
    const listing = api.topics(queryParams(url, ["board", "q", "sort", "unanswered", "chart", "cursor"]), request.signal);
    const readBoards = () => api.boards(request.signal).then(result => result.items).catch(() => []);
    const boards = prefetchedBoards ? prefetchedBoards.then(items => items ?? readBoards()) : readBoards();
    return { boards, topics: await listing };
  });
}
export function meta() { return [{ title: `${m.discussion_forum()} - ${m.site_name()}` }]; }
export default function Forum({ loaderData }: Route.ComponentProps) {
  const { boards, topics } = loaderData.page, location = useLocation(), params = new URLSearchParams(location.search), [searchInvalid, setSearchInvalid] = useState(false);
  const forumHref = localizeHref("/forum");
  const boardLabels = (boardId: string) => <Suspense fallback={null}><Await resolve={boards}>
    {(items: DiscussionBoard[]) => items.find(board => board.id === boardId)?.name}
  </Await></Suspense>;
  function boardHref(id?:string){const next=new URLSearchParams();for(const key of ["q","sort","unanswered","chart"]){const value=params.get(key);if(value)next.set(key,value);}if(id)next.set("board",id);return `${forumHref}${next.size?`?${next}`:""}`;}
  const filtered=["q","board","unanswered","chart"].some(key=>Boolean(params.get(key)));
  return <main className="community-forum-page space-y-6"><header className="community-page-heading"><PageTitle description={m.discussion_forum_hint()}>{m.discussion_forum()}</PageTitle><Button asChild className="min-h-11"><Link to={`${localizeHref("/forum/new")}${params.get("chart") ? `?chart=${encodeURIComponent(params.get("chart")!)}` : ""}`}>{m.discussion_new()}</Link></Button></header>
    <div className="community-forum-layout"><aside className="community-forum-sidebar"><nav aria-label={m.ui_forum_browse()} className="community-panel space-y-3"><h2 className="community-nav-label">{m.ui_forum_browse()}</h2><Link className="community-board-link" aria-current={!params.get("board")?"page":undefined} to={boardHref()}>{m.discussion_all()}</Link><Suspense fallback={null}><Await resolve={boards}>{(items: DiscussionBoard[]) => items.map(board=><Link key={board.id} to={boardHref(board.id)} aria-current={params.get("board")===board.id?"page":undefined} className="community-board-link"><span className="flex flex-wrap justify-between gap-2 font-semibold">{board.name}{board.readOnly?<span className="community-status">{m.discussion_readonly()}</span>:null}</span><span className="text-xs leading-5 text-muted-foreground">{board.description}</span><span className="text-xs text-muted-foreground">{m.discussion_board_counts({topics:String(board.topicCount),replies:String(board.replyCount)})}</span></Link>)}</Await></Suspense></nav></aside>
    <div className="min-w-0 space-y-6"><Form method="get" role="search" aria-label={m.discussion_search()} onSubmit={event=>{const value=new FormData(event.currentTarget).get("q");if(typeof value==="string"&&Array.from(value).length>120){event.preventDefault();setSearchInvalid(true);}else setSearchInvalid(false);}} className="community-filter space-y-4" key={location.search}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"><label className="grid gap-1 text-sm">{m.discussion_search()}<input name="q" type="search" defaultValue={params.get("q")??""} maxLength={240} className="min-h-11 min-w-0 rounded border bg-background px-3"/></label><label className="grid gap-1 text-sm">{m.discussion_sort()}<Select name="sort" defaultValue={params.get("sort")??"activity"} className="min-h-11 min-w-0 rounded border bg-background px-2"><option value="activity">{m.discussion_activity()}</option><option value="published">{m.discussion_published()}</option></Select></label></div>
      <input type="hidden" name="board" value={params.get("board")??""}/><div className="community-toolbar justify-between"><label className="flex min-h-11 items-center gap-2 text-sm"><Checkbox name="unanswered" value="true" defaultChecked={params.get("unanswered")==="true"}/>{m.discussion_unanswered()}</label><div className="community-toolbar"><Button type="submit" className="min-h-11">{m.discussion_apply()}</Button>{filtered?<Link className="community-inline-action" to={forumHref}>{m.ui_clear_filters()}</Link>:null}</div></div>
      <details className="community-advanced" open={params.has("chart")||undefined}><summary>{m.ui_forum_advanced()}</summary><label className="mt-3 grid max-w-xs gap-1 text-sm">{m.discussion_chart_filter()}<input name="chart" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue={params.get("chart")??""} className="min-h-11 min-w-0 rounded border bg-background px-3"/></label></details><p className="text-xs text-muted-foreground">{m.discussion_search_hint()}</p>
    </Form>{searchInvalid?<p role="alert" className="text-sm text-destructive">{m.discussion_search_hint()}</p>:null}
    {topics.pinned.length?<section aria-label={m.discussion_pinned()} className="space-y-3"><h2 className="community-section-title">{m.discussion_pinned()}</h2><MotionGroup className="community-topic-list">{topics.pinned.map(topic=><DiscussionTopicRow key={topic.id} topic={topic} boardName={boardLabels(topic.boardId)}/>)}</MotionGroup></section>:null}
    <section aria-label={m.ui_forum_topics()} className="space-y-3"><div className="community-section-heading"><Suspense fallback={<h2 className="community-section-title">{m.ui_forum_topics()}</h2>}><Await resolve={boards}>{(items: DiscussionBoard[]) => {
      const selected = items.find(board => board.id === params.get("board"));
      return <><h2 className="community-section-title">{selected?.name ?? m.ui_forum_topics()}</h2>{selected?.readOnly ? <span className="community-status">{m.discussion_readonly()}</span> : null}</>;
    }}</Await></Suspense></div>{topics.items.length?<MotionGroup className="community-topic-list">{topics.items.map(topic=><DiscussionTopicRow key={topic.id} topic={topic} boardName={boardLabels(topic.boardId)}/>)}</MotionGroup>:<div className="community-empty space-y-3"><p className="font-medium text-foreground">{m.discussion_empty()}</p><p>{m.ui_forum_empty_hint()}</p>{filtered?<Link className="community-inline-action" to={forumHref}>{m.ui_clear_filters()}</Link>:null}</div>}</section><DiscussionPager nextCursor={topics.nextCursor}/></div></div></main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DiscussionError error={error} />; }

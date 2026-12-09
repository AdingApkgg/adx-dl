import { Select, Checkbox } from "@/client/components/ui/form-controls";
import { MotionGroup } from "../components/motion-ui";
import { Button } from "@/client/components/ui/button";
import { ChevronRightIcon } from "@/client/components/ui/icons";
import { Input } from "@/client/components/ui/input";
import { Suspense, useState } from "react";
import type { DiscussionBoard } from "@/shared/discussions";
import { Await, Form, Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { DiscussionPager, DiscussionTopicRow, loadDiscussion, queryParams } from "../components/discussion-ui";
import { DiscussionError } from "../components/discussion-ui";
import { PageTitle } from "../components/page-title";
import { EmptyState } from "../components/ui-states";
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
  return <main className="community-catalog-page community-catalog-workspace community-forum-page">
    <header className="community-catalog-masthead">
      <div className="community-catalog-heading">
        <PageTitle description={m.discussion_forum_hint()}>{m.discussion_forum()}</PageTitle>
        <Button asChild className="min-h-11"><Link to={`${localizeHref("/forum/new")}${params.get("chart") ? `?chart=${encodeURIComponent(params.get("chart")!)}` : ""}`}>{m.discussion_new()}</Link></Button>
      </div>
    </header>
    <div className="community-forum-layout">
      <aside className="community-forum-sidebar">
        <nav aria-label={m.ui_forum_browse()} className="community-panel community-forum-boards">
          <h2 className="community-nav-label">{m.ui_forum_browse()}</h2>
          <Link className="community-board-link" aria-current={!params.get("board") ? "page" : undefined} to={boardHref()}>{m.discussion_all()}</Link>
          <Suspense fallback={null}>
            <Await resolve={boards}>{(items: DiscussionBoard[]) => items.map(board => (
              <Link key={board.id} to={boardHref(board.id)} aria-current={params.get("board") === board.id ? "page" : undefined} className="community-board-link">
                <span className="community-board-name">{board.name}{board.readOnly ? <span className="community-status">{m.discussion_readonly()}</span> : null}</span>
                <span className="community-board-description">{board.description}</span>
                <span className="community-board-description">{m.discussion_board_counts({ topics: String(board.topicCount), replies: String(board.replyCount) })}</span>
              </Link>
            ))}</Await>
          </Suspense>
        </nav>
      </aside>
      <div className="community-forum-topics">
        <Form method="get" role="search" aria-label={m.discussion_search()} onSubmit={event => {
          const value = new FormData(event.currentTarget).get("q");
          const invalid = typeof value === "string" && Array.from(value).length > 120;
          if (invalid) event.preventDefault();
          setSearchInvalid(invalid);
        }} className="community-panel community-forum-filter" key={location.search}>
          <label className="community-forum-query">
            <span className="sr-only">{m.discussion_search()}</span>
            <Input name="q" type="search" defaultValue={params.get("q") ?? ""} maxLength={240} className="min-h-11" placeholder={m.discussion_search()} />
          </label>
          <label className="community-forum-sort">
            <span className="sr-only">{m.discussion_sort()}</span>
            <Select name="sort" defaultValue={params.get("sort") ?? "activity"} className="min-h-11">
              <option value="activity">{m.discussion_activity()}</option>
              <option value="published">{m.discussion_published()}</option>
            </Select>
          </label>
          <Button type="submit" className="community-forum-apply min-h-11">{m.discussion_apply()}</Button>
          <input type="hidden" name="board" value={params.get("board") ?? ""} />
          <label className="community-forum-unanswered flex min-h-11 items-center gap-2 text-base">
            <Checkbox name="unanswered" value="true" defaultChecked={params.get("unanswered") === "true"} />
            {m.discussion_unanswered()}
          </label>
          {filtered ? <Link className="community-inline-action community-forum-clear" to={forumHref}>{m.ui_clear_filters()}</Link> : null}
          <details className="community-advanced community-forum-advanced" open={params.has("chart") || undefined}>
            <summary><ChevronRightIcon className="community-disclosure-chevron" size={12} aria-hidden="true" />{m.ui_forum_advanced()}</summary>
            <label className="mt-2 grid max-w-xs gap-1 text-base">
              {m.discussion_chart_filter()}
              <Input name="chart" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue={params.get("chart") ?? ""} className="min-h-11" />
            </label>
            <p className="mt-2 text-base text-muted-foreground">{m.discussion_search_hint()}</p>
          </details>
        </Form>
        {searchInvalid ? <p role="alert" className="text-base text-destructive">{m.discussion_search_hint()}</p> : null}
    {topics.pinned.length?<section aria-label={m.discussion_pinned()} className="space-y-3"><h2 className="community-section-title">{m.discussion_pinned()}</h2><MotionGroup className="community-topic-list">{topics.pinned.map(topic=><DiscussionTopicRow key={topic.id} topic={topic} boardName={boardLabels(topic.boardId)} headingLevel={3}/>)}</MotionGroup></section>:null}
    <section aria-label={m.ui_forum_topics()} className="space-y-3"><div className="community-section-heading"><Suspense fallback={<h2 className="community-section-title">{m.ui_forum_topics()}</h2>}><Await resolve={boards}>{(items: DiscussionBoard[]) => {
      const selected = items.find(board => board.id === params.get("board"));
      return <><h2 className="community-section-title">{selected?.name ?? m.ui_forum_topics()}</h2>{selected?.readOnly ? <span className="community-status">{m.discussion_readonly()}</span> : null}</>;
    }}</Await></Suspense></div>{topics.items.length?<MotionGroup className="community-topic-list">{topics.items.map(topic=><DiscussionTopicRow key={topic.id} topic={topic} boardName={boardLabels(topic.boardId)} headingLevel={3}/>)}</MotionGroup>:<EmptyState title={m.discussion_empty()} description={m.ui_forum_empty_hint()}>{filtered?<Link className="community-inline-action" to={forumHref}>{m.ui_clear_filters()}</Link>:null}</EmptyState>}</section><DiscussionPager nextCursor={topics.nextCursor}/></div></div></main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DiscussionError error={error} />; }

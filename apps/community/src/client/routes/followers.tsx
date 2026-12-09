import { LocalTime } from "../components/local-time";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Form, Link, useRevalidator, useSearchParams } from "react-router";

import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { Button } from "@/client/components/ui/button";
import { Select } from "@/client/components/ui/form-controls";
import { Input } from "@/client/components/ui/input";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import { FOLLOWER_SEARCH_MAX, type FollowerItem } from "@/shared/following";

import { Avatar } from "../components/avatar";
import { DiscussionError, DiscussionPager, PrivateDiscussionGuard, useDiscussionTask } from "../components/discussion-ui";
import { MotionSurface } from "../components/motion-ui";
import { PageTitle } from "../components/page-title";
import { SocialEmpty, SocialNavigation } from "../components/social-ui";
import { getBrowserApi } from "../lib/browser";
import { loadFollowing } from "../lib/following";
import { followingApi } from "../queries/following";
import type { Route } from "./+types/followers";

export { headers, shouldRevalidate } from "../lib/following";

export function meta() {
  return [{ title: `${m.followers_title()} - ${m.site_name()}` }, { name: "robots", content: "noindex, nofollow" }];
}

function followerFilters(params: URLSearchParams) {
  const filter = params.get("filter");
  return {
    q: params.get("q")?.trim() ?? "",
    filter: filter === "mutual" || filter === "not_following" ? filter : undefined,
  } as const;
}

export function loader({ context, url }: Route.LoaderArgs) {
  return loadFollowing(context, url, api => api.followers({
    ...followerFilters(url.searchParams), cursor: url.searchParams.get("cursor") ?? undefined,
  }));
}

export default function Followers({ loaderData }: Route.ComponentProps) {
  const { page, userId } = loaderData;
  const [params] = useSearchParams();
  const { q, filter } = followerFilters(params);
  const filtered = Boolean(q || filter);
  const base = localizeHref("/me/followers");

  return <PrivateDiscussionGuard userId={userId}><main className="community-social-page space-y-6">
    <PageTitle description={m.followers_hint()}>{m.followers_title()}</PageTitle>
    <SocialNavigation view="followers" />
    <div className="community-panel flex flex-wrap justify-between gap-3 text-base">
      <p>{m.followers_total({ count: String(page.totals.followers) })}</p>
      <p className="text-muted-foreground">{m.followers_mutual_total({ count: String(page.totals.mutual) })}</p>
    </div>
    <Form key={JSON.stringify([q, filter])} action={base} method="get" role="search" className="community-filter flex flex-wrap items-end gap-3">
      <label className="grid min-w-0 flex-1 basis-48 gap-1 text-base font-medium">
        {m.followers_search()}<Input name="q" type="search" defaultValue={q} maxLength={FOLLOWER_SEARCH_MAX} className="min-h-11" />
      </label>
      <label className="grid gap-1 text-base font-medium">
        {m.followers_filter()}
        <Select name="filter" defaultValue={filter ?? ""} className="min-h-11 rounded border bg-background px-2">
          <option value="">{m.followers_filter_all()}</option>
          <option value="mutual">{m.followers_mutual()}</option>
          <option value="not_following">{m.followers_not_following()}</option>
        </Select>
      </label>
      <Button type="submit" className="min-h-11">{m.public_charts_search()}</Button>
      {filtered ? <Button asChild variant="ghost" className="min-h-11"><Link to={base}>{m.ui_clear_filters()}</Link></Button> : null}
    </Form>
    {page.items.length ? <div className="grid gap-4 xl:grid-cols-2">
      {page.items.map(item => <FollowerCard key={`${userId}/${item.id}`} item={item} userId={userId} />)}
    </div> : <SocialEmpty title={filtered ? m.followers_empty_filtered() : m.followers_empty()} />}
    <DiscussionPager nextCursor={page.nextCursor} />
  </main></PrivateDiscussionGuard>;
}

function FollowerCard({ item, userId }: { item: FollowerItem; userId: string }) {
  const { follower, followedAt, relationship } = item;
  const task = useDiscussionTask();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const queryClient = useQueryClient();
  const revalidator = useRevalidator();

  async function followBack() {
    await task.run(async () => {
      try {
        await followingApi(getBrowserApi()).set(follower.publicId, {
          expectedRevision: relationship.revision, following: true, notify: false,
        }, userId);
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) void revalidator.revalidate();
        throw error;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["following"] }),
        revalidator.revalidate(),
      ]);
    });
  }

  async function removeFollower() {
    if (!await task.run(() => followingApi(getBrowserApi()).removeFollower(follower.publicId, userId))) return;
    setConfirmRemove(false);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["following"] }),
      queryClient.invalidateQueries({ queryKey: ["me", "notifications", "count"] }),
      revalidator.revalidate(),
    ]);
  }

  return <MotionSurface as="article" className="community-follow-card community-panel">
    <Link to={localizeHref(`/u/${follower.publicId}`)} className="flex min-h-11 min-w-0 items-center gap-3">
      <Avatar id={follower.publicId} name={follower.name} image={follower.image} size={48} />
      <div className="min-w-0 space-y-1">
        <h2 className="break-words font-semibold">{follower.name}</h2>
        <p className="text-base text-muted-foreground">{m.user_page_id({ id: follower.publicId })}</p>
      </div>
    </Link>
    <p className="text-base text-muted-foreground"><LocalTime value={followedAt} dateOnly label={date => m.ui_social_followed_since({ date })} /></p>
    <div className="flex flex-wrap items-center gap-2">
      {relationship.following
      ? <span className="w-fit rounded bg-muted px-2 py-1 text-base">{m.followers_mutual()}</span>
      : <Button type="button" size="sm" className="w-fit" disabled={task.pending} onClick={() => { void followBack(); }}>{m.followers_follow_back()}</Button>}
      <Button type="button" size="sm" variant="ghost" disabled={task.pending} onClick={() => setConfirmRemove(true)}>{m.followers_remove()}</Button>
    </div>
    <ConfirmationDialog open={confirmRemove} onOpenChange={setConfirmRemove} title={m.followers_remove()}
      description={m.followers_remove_hint({ name: follower.name })} confirmLabel={m.followers_remove()} cancelLabel={m.dash_cancel()}
      pending={task.pending} onConfirm={() => void removeFollower()}>{task.feedback}</ConfirmationDialog>
    {!confirmRemove ? task.feedback : null}
  </MotionSurface>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <DiscussionError error={error} />;
}

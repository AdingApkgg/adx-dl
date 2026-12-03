import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useRevalidator } from "react-router";

import { Button } from "@/client/components/ui/button";
import { Checkbox } from "@/client/components/ui/form-controls";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import type { NotificationPreferences } from "@/shared/following";

import { AccountBlockButton } from "../components/account-block-button";
import { Avatar } from "../components/avatar";
import { DiscussionError, DiscussionPager, PrivateDiscussionGuard, useDiscussionTask } from "../components/discussion-ui";
import { PageTitle, textLinkClass } from "../components/page-title";
import { SocialEmpty, SocialNavigation } from "../components/social-ui";
import { getBrowserApi } from "../lib/browser";
import { loadFollowing } from "../lib/following";
import { followingApi } from "../queries/following";
import type { Route } from "./+types/social-settings";

export { headers, shouldRevalidate } from "../lib/following";

export function loader({ context, url }: Route.LoaderArgs) {
  return loadFollowing(context, url, async api => {
    const [preferences, blocks] = await Promise.all([
      api.notificationPreferences(), api.blocks(url.searchParams.get("cursor") ?? undefined),
    ]);
    return { preferences, blocks };
  });
}

export function meta() {
  return [{ title: `${m.social_settings()} - ${m.site_name()}` }, { name: "robots", content: "noindex, nofollow" }];
}

export default function SocialSettings({ loaderData }: Route.ComponentProps) {
  const { page, userId } = loaderData;
  const revalidator = useRevalidator();
  return <PrivateDiscussionGuard userId={userId}><main className="community-social-page space-y-6">
    <PageTitle description={m.social_settings_hint()}>{m.social_settings()}</PageTitle>
    <SocialNavigation view="settings" />
    <NotificationPreferencesForm key={userId} userId={userId} initial={page.preferences} />
    <section aria-labelledby="blocked-heading" className="space-y-4">
      <h2 id="blocked-heading" className="community-section-title">{m.social_settings_blocks()}</h2>
      {page.blocks.items.length ? <ul className="space-y-3">
        {page.blocks.items.map(item => <li key={item.id} className="community-panel flex flex-wrap items-center justify-between gap-3">
          <Link className={`${textLinkClass} flex min-h-11 min-w-0 items-center gap-3`} to={localizeHref(`/u/${item.account.publicId}`)}>
            <Avatar id={item.account.publicId} name={item.account.name} image={item.account.image} size={40} />
            <span className="break-words">{item.account.name}</span>
          </Link>
          <AccountBlockButton account={item.account} blocked userId={userId} onChanged={() => revalidator.revalidate()} />
        </li>)}
      </ul> : <SocialEmpty title={m.social_settings_no_blocks()} />}
      <DiscussionPager nextCursor={page.blocks.nextCursor} />
    </section>
  </main></PrivateDiscussionGuard>;
}

function NotificationPreferencesForm({ userId, initial }: { userId: string; initial: NotificationPreferences }) {
  const task = useDiscussionTask();
  const client = useQueryClient();
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(false);
  const fields = [
    ["newFollower", m.social_settings_new_follower()],
    ["reply", m.social_settings_replies()],
    ["authorUpdate", m.social_settings_author_updates()],
  ] as const;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    if (await task.run(async () => {
      const updated = await followingApi(getBrowserApi()).setNotificationPreferences(value, userId);
      setValue(updated);
      await client.invalidateQueries({ queryKey: ["me", "notifications", "count"] });
    })) setSaved(true);
  }

  return <form onSubmit={event => void submit(event)} aria-labelledby="social-notification-preferences" className="community-panel space-y-3">
    <h2 id="social-notification-preferences" className="community-section-title">{m.social_settings_notices()}</h2>
    <div className="grid gap-1">
      {fields.map(([key, label]) => <label key={key} className="flex min-h-11 items-center gap-2 text-sm">
        <Checkbox disabled={task.pending} checked={value[key]} onChange={event => {
          setValue({ ...value, [key]: event.target.checked });
          setSaved(false);
        }} />{label}
      </label>)}
    </div>
    <Button type="submit" className="min-h-11" disabled={task.pending}>{m.site_save()}</Button>
    {task.feedback}
    {saved ? <p role="status" className="text-sm">{m.social_settings_saved()}</p> : null}
  </form>;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DiscussionError error={error} />; }

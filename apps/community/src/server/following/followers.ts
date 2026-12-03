import { sql } from "drizzle-orm";
import type { FollowerFilter, FollowersPage } from "@/shared/following";
import { isPublicUserId } from "@/shared/user-public-id";
import type { Db } from "../db/client";
import { requireActiveSocialUser } from "../services/social-page";
import { assertFollowingReady, effectiveFollow, exported, followingPage, rows } from "./core";

type FollowerQuery = { cursor?: string; q?: string; filter?: FollowerFilter };
type FollowerRow = {
  id: string;
  followed_at: string;
  public_id: string;
  name: string;
  image: string | null;
  reciprocal_revision: number;
  reciprocal_following: boolean;
  reciprocal_followed_at: string | null;
  reciprocal_notify_since: string | null;
};
type Totals = { followers: number; mutual: number };

export async function listFollowers(db: Db, userId: string, input: FollowerQuery): Promise<FollowersPage> {
  await requireActiveSocialUser(db, userId);
  await assertFollowingReady(db, userId);
  const q = input.q ?? "";
  const page = followingPage(input.cursor, JSON.stringify(["followers", userId, input.filter ?? null, q]));
  const search = !q ? sql``
    : isPublicUserId(q) ? sql`and public_id = ${q}::bigint`
    : /^[0-9]+$/u.test(q) ? sql`and false`
    : sql`and strpos(lower(name), lower(${q})) > 0`;
  const reciprocal = input.filter === "mutual" ? sql`and reciprocal_following`
    : input.filter === "not_following" ? sql`and not reciprocal_following`
    : sql``;
  const after = page.cursor
    ? sql`and (followed_at, id) < (${page.cursor.at}::timestamptz, ${page.cursor.id}::uuid)`
    : sql``;

  // Count the same visible cohort as the list, including when search has no results.
  const result = await rows<Totals & (FollowerRow | { id: null })>(db, sql`
    with followers as (
      select f.id, date_trunc('milliseconds', f.followed_at) as followed_at, p.public_id, u.name, u.image,
        coalesce(r.revision, 0) as reciprocal_revision,
        (${effectiveFollow("r")}) as reciprocal_following,
        r.followed_at as reciprocal_followed_at, r.notify_since as reciprocal_notify_since
      from community_follows f
      join "user" owner on owner.id = f.author_id and owner.status = 'active'
      join "user" u on u.id = f.user_id and u.status = 'active'
      join user_public_ids p on p.user_id = u.id and p.journal_sequence <= ${exported}
      left join community_follows r on r.user_id = f.author_id and r.author_id = f.user_id
        and r.journal_sequence <= ${exported}
      where f.author_id = ${userId} and ${effectiveFollow()} and f.journal_sequence <= ${exported}
    ), totals as (
      select count(*)::int as followers, count(*) filter (where reciprocal_following)::int as mutual from followers
    ), page as (
      select id, followed_at, public_id::text as public_id, name, image, reciprocal_revision, reciprocal_following,
        reciprocal_followed_at, reciprocal_notify_since
      from followers
      where true ${search} ${reciprocal} ${after}
      order by followed_at desc, id desc
      limit ${page.limit + 1}
    )
    select totals.*, page.* from totals left join page on true
    order by page.followed_at desc, page.id desc
  `);
  const visible = result.filter((row): row is Totals & FollowerRow => row.id !== null);
  const last = visible[page.limit - 1];
  return {
    items: visible.slice(0, page.limit).map(row => ({
      id: row.id,
      follower: { publicId: row.public_id, name: row.name, image: row.image },
      followedAt: new Date(row.followed_at).toISOString(),
      relationship: {
        revision: row.reciprocal_revision,
        following: row.reciprocal_following,
        notify: row.reciprocal_following && Boolean(row.reciprocal_notify_since),
        followedAt: row.reciprocal_following && row.reciprocal_followed_at ? new Date(row.reciprocal_followed_at).toISOString() : null,
      },
    })),
    nextCursor: visible.length > page.limit && last ? page.encode(new Date(last.followed_at), last.id) : null,
    totals: { followers: result[0]?.followers ?? 0, mutual: result[0]?.mutual ?? 0 },
  };
}

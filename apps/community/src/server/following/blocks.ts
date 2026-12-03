import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { BlockedAccountItem, FollowingPage } from "@/shared/following";
import type { JournalBarrierContext } from "../charts/publication-journal";
import { awaitChatPrivacy, recordChatPrivacy } from "../chat/privacy-journal";
import { chatChanged } from "../chat/realtime";
import type { Db } from "../db/client";
import { chatBlocks } from "../db/schema";
import { requireActiveSocialUser } from "../services/social-page";
import { effectiveAccountBlock } from "../services/social-privacy";
import type { DbTransaction } from "../storage/contracts";
import { withStorageTransaction } from "../storage/transactions";
import { exported, followingPage, missing, rows } from "./core";
import { authorIdentity } from "./relationships";

export async function writeAccountBlock(tx: DbTransaction, actor: string, target: string, blocked: boolean) {
  const key = and(eq(chatBlocks.blockerId, actor), eq(chatBlocks.blockedId, target));
  const [prior] = await tx.select().from(chatBlocks).where(key);
  if ((prior?.blocked ?? false) === blocked) return prior?.journalSequence ?? 0;
  const journalSequence = await recordChatPrivacy(tx, { version: 1, action: blocked ? "block" : "unblock", actorId: actor, otherUserId: target });
  const createdAt = blocked ? new Date() : prior?.createdAt ?? new Date();
  await tx.insert(chatBlocks).values({ blockerId: actor, blockedId: target, blocked, journalSequence, createdAt })
    .onConflictDoUpdate({ target: [chatBlocks.blockerId, chatBlocks.blockedId], set: { blocked, journalSequence, createdAt } });
  return journalSequence;
}

export async function getAccountBlock(db: Db, actor: string, publicId: string) {
  await requireActiveSocialUser(db, actor);
  const target = await authorIdentity(db, publicId);
  const [row] = await rows(db, sql`select 1 from chat_blocks b
    where b.blocker_id = ${actor} and b.blocked_id = ${target.id} and ${effectiveAccountBlock()}`);
  return { blocked: Boolean(row) };
}

export async function setAccountBlock(ctx: JournalBarrierContext, actor: string, publicId: string, blocked: boolean) {
  const target = await authorIdentity(ctx.db, publicId);
  if (target.id === actor) throw new HTTPException(400);
  const sequence = await withStorageTransaction(ctx.db, async tx => {
    const accounts = await rows<{ id: string; status: string }>(tx, sql`
      select id,status from "user" where id in (${actor},${target.id}) order by id collate "C" for update`);
    if (accounts.find(account => account.id === actor)?.status !== "active") throw new HTTPException(403);
    const other = accounts.find(account => account.id === target.id);
    if (!other || (blocked && other.status !== "active")) throw missing();
    return writeAccountBlock(tx, actor, target.id, blocked);
  });
  if (blocked) chatChanged(actor, target.id);
  await awaitChatPrivacy(ctx, sequence);
  if (!blocked) chatChanged(actor, target.id);
}

type BlockRow = { id: string; public_id: string; name: string; image: string | null; blocked_at: string };
export async function listBlockedAccounts(db: Db, actor: string, cursor?: string): Promise<FollowingPage<BlockedAccountItem>> {
  await requireActiveSocialUser(db, actor);
  const page = followingPage(cursor, `blocks:${actor}`);
  const result = await rows<BlockRow>(db, sql`
    select b.id, p.public_id::text, u.name, u.image, date_trunc('milliseconds',b.created_at) as blocked_at
    from chat_blocks b join "user" owner on owner.id=b.blocker_id and owner.status='active'
    join "user" u on u.id=b.blocked_id and u.status='active'
    join user_public_ids p on p.user_id=u.id and p.journal_sequence<=${exported}
    where b.blocker_id=${actor} and ${effectiveAccountBlock()}
    ${page.cursor ? sql`and (date_trunc('milliseconds',b.created_at),b.id)<(${page.cursor.at}::timestamptz,${page.cursor.id}::uuid)` : sql``}
    order by blocked_at desc,b.id desc limit ${page.limit + 1}
  `);
  const items = result.slice(0, page.limit).map(row => ({
    id: row.id, account: { publicId: row.public_id, name: row.name, image: row.image }, blockedAt: new Date(row.blocked_at).toISOString(),
  }));
  const last = result[page.limit - 1];
  return { items, nextCursor: last && result.length > page.limit ? page.encode(new Date(last.blocked_at), last.id) : null };
}

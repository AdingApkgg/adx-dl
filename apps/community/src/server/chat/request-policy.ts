import { eq, sql, type SQLWrapper } from "drizzle-orm";
import type { ChatRequestPolicy } from "@/shared/chat";
import type { JournalBarrierContext } from "../charts/publication-journal";
import { chatPreferences } from "../db/schema";
import { effectiveFollow, rows, type Handle } from "../following/core";
import { requireActiveSocialUser, withSocialUser } from "../services/social-page";
import { socialJournalExported } from "../services/social-privacy";
import { awaitChatPrivacy, recordChatPrivacy } from "./privacy-journal";

/** Do not advertise or allow a pending change until the external journal confirms it. */
export const effectiveRequestPolicy = sql<ChatRequestPolicy>`case
  when coalesce(${chatPreferences.requestJournalSequence}, 0) = 0
  then case when ${chatPreferences.enabled} then 'all' else 'off' end
  when ${chatPreferences.requestJournalSequence} <= ${socialJournalExported}
  then ${chatPreferences.requestPolicy} else 'off' end`;

export function mutualFollowers(first: string, second: SQLWrapper | string) {
  return sql`exists (
    select 1 from community_follows first_follow
    join community_follows second_follow
      on second_follow.user_id=first_follow.author_id and second_follow.author_id=first_follow.user_id
    where first_follow.user_id=${first} and first_follow.author_id=${second}
      and ${effectiveFollow("first_follow")} and ${effectiveFollow("second_follow")}
      and first_follow.journal_sequence <= ${socialJournalExported} and second_follow.journal_sequence <= ${socialJournalExported}
  )`;
}

export async function getChatRequestPolicy(db: Handle, actor: string): Promise<ChatRequestPolicy> {
  const [row] = await db.select({ policy: effectiveRequestPolicy }).from(chatPreferences).where(eq(chatPreferences.userId, actor));
  return row?.policy ?? "off";
}

export async function chatRequestAllowed(db: Handle, actor: string, recipient: string) {
  const policy = await getChatRequestPolicy(db, recipient);
  if (policy !== "mutual") return policy === "all";
  const [row] = await rows<{ allowed: boolean }>(db, sql`select ${mutualFollowers(actor, recipient)} as allowed`);
  return row.allowed;
}

export async function setChatPreference(ctx: JournalBarrierContext, actor: string, input: ChatRequestPolicy | boolean) {
  const requestPolicy = typeof input === "boolean" ? input ? "all" : "off" : input;
  await requireActiveSocialUser(ctx.db, actor);
  const sequence = await withSocialUser(ctx.db, actor, async tx => {
    const [prior] = await tx.select().from(chatPreferences).where(eq(chatPreferences.userId, actor));
    // An old web instance can still toggle the legacy field while the migration is deployed.
    const currentPolicy = prior?.requestJournalSequence ? prior.requestPolicy : prior?.enabled ? "all" : "off";
    if (currentPolicy === requestPolicy) return prior?.requestJournalSequence ?? 0;
    const requestJournalSequence = await recordChatPrivacy(tx, { version: 1, action: "request_policy", actorId: actor, policy: requestPolicy });
    const values = { enabled: requestPolicy === "all", requestPolicy, requestJournalSequence };
    await tx.insert(chatPreferences).values({ userId: actor, ...values })
      .onConflictDoUpdate({ target: chatPreferences.userId, set: values });
    return requestJournalSequence;
  });
  await awaitChatPrivacy(ctx, sequence);
}

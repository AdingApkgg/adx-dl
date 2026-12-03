import { eq, sql, type SQLWrapper } from "drizzle-orm";
import type { NotificationPreferences } from "@/shared/following";
import type { JournalBarrierContext } from "../charts/publication-journal";
import { socialNotificationPreferences } from "../db/schema";
import { requireActiveSocialUser, withSocialUser } from "../services/social-page";
import { socialJournalExported } from "../services/social-privacy";
import { changed, rows, type Handle } from "./core";
import { awaitPrivateJournal, recordPrivateFact } from "./journal";

const defaults: NotificationPreferences = { newFollower: true, reply: true, authorUpdate: true };
const preferenceColumns = {
  newFollower: sql`p.new_follower`,
  reply: sql`p.reply`,
  authorUpdate: sql`p.author_update`,
};

export function socialNotificationAllowed(userId: SQLWrapper | string, kind: keyof NotificationPreferences) {
  return sql`coalesce((select ${preferenceColumns[kind]} and p.journal_sequence <= ${socialJournalExported}
    from social_notification_preferences p where p.user_id = ${userId}), true)`;
}

export async function allowsSocialNotification(db: Handle, userId: string, kind: keyof NotificationPreferences) {
  const [row] = await rows<{ allowed: boolean }>(db, sql`select ${socialNotificationAllowed(userId, kind)} as allowed`);
  return row.allowed;
}

export async function getNotificationPreferences(db: JournalBarrierContext["db"], actor: string): Promise<NotificationPreferences> {
  await requireActiveSocialUser(db, actor);
  const [row] = await db.select().from(socialNotificationPreferences).where(eq(socialNotificationPreferences.userId, actor));
  return row ? { newFollower: row.newFollower, reply: row.reply, authorUpdate: row.authorUpdate } : defaults;
}

export async function setNotificationPreferences(ctx: JournalBarrierContext, actor: string, input: NotificationPreferences) {
  const sequence = await withSocialUser(ctx.db, actor, async tx => {
    const [prior] = await tx.select().from(socialNotificationPreferences).where(eq(socialNotificationPreferences.userId, actor));
    const current = prior ?? defaults;
    if (current.newFollower === input.newFollower && current.reply === input.reply && current.authorUpdate === input.authorUpdate)
      return prior?.journalSequence ?? 0;
    const revision = (prior?.revision ?? 0) + 1;
    if (revision > 2147483647) throw changed();
    const journalSequence = await recordPrivateFact(tx, { version: 1, entity: "preferences", id: actor, userId: actor, revision, ...input });
    const values = { ...input, revision, journalSequence };
    await tx.insert(socialNotificationPreferences).values({ userId: actor, ...values })
      .onConflictDoUpdate({ target: socialNotificationPreferences.userId, set: values });
    return journalSequence;
  });
  await awaitPrivateJournal(ctx, sequence);
  return input;
}

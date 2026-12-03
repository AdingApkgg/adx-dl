import { sql, type SQLWrapper } from "drizzle-orm";

export const socialJournalExported = sql`coalesce((select exported_sequence from storage_journal_progress where id = 'global'), 0)`;

/** A block denies immediately; an unblock takes effect only after export. */
export function effectiveAccountBlock(alias = "b") {
  const b = sql.raw(alias);
  return sql`(${b}.blocked or ${b}.journal_sequence > ${socialJournalExported})`;
}

export function notBlockedBetween(first: SQLWrapper | string, second: SQLWrapper | string) {
  return sql`not exists (
    select 1 from chat_blocks b where ${effectiveAccountBlock()} and (
      (b.blocker_id = ${first} and b.blocked_id = ${second}) or
      (b.blocker_id = ${second} and b.blocked_id = ${first})
    )
  )`;
}

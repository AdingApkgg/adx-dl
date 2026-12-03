import type { Client } from "pg";
import { privateChatFact } from "../../src/shared/private-chat-journal";
import type { JournalRecord } from "./journal";

export async function replayChatFact(c: Pick<Client, "query">, record: JournalRecord) {
  const fact = privateChatFact.parse(record.payload);
  if (fact.action === "request_policy") {
    await c.query(`
      insert into chat_preferences (user_id, enabled, request_policy, request_journal_sequence)
      select $1, $2::text = 'all', $2::text, $3 where exists (select 1 from "user" where id=$1)
      on conflict (user_id) do update set enabled=excluded.enabled, request_policy=excluded.request_policy,
        request_journal_sequence=excluded.request_journal_sequence
      where chat_preferences.request_journal_sequence <= excluded.request_journal_sequence
    `, [fact.actorId, fact.policy, record.sequence]);
    return;
  }
  if (fact.action === "block" || fact.action === "unblock") {
    await c.query(`
      insert into chat_blocks (blocker_id, blocked_id, blocked, journal_sequence, created_at)
      select $1, $2, $3, $4, $5
      where (select count(*) from "user" where id in ($1, $2)) = 2
      on conflict (blocker_id, blocked_id) do update set blocked=excluded.blocked, journal_sequence=excluded.journal_sequence,
        created_at=case when excluded.blocked then excluded.created_at else chat_blocks.created_at end
      where chat_blocks.journal_sequence <= excluded.journal_sequence
    `, [fact.actorId, fact.otherUserId, fact.action === "block", record.sequence, record.createdAt]);
    return;
  }

  const [low, high] = [fact.actorId, fact.otherUserId].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  // The thread may have been created after the snapshot. Retain the denial without recreating it or its first message.
  await c.query(`
    insert into chat_request_cutoffs (user_low_id, user_high_id, journal_sequence)
    select $1, $2, $3
    where (select count(*) from "user" where id in ($1, $2)) = 2
    on conflict (user_low_id, user_high_id) do update set journal_sequence=excluded.journal_sequence
    where chat_request_cutoffs.journal_sequence < excluded.journal_sequence
  `, [low, high, record.sequence]);
  await c.query(`
    update chat_threads set status='rejected', privacy_sequence=$3
    where user_low_id=$1 and user_high_id=$2 and privacy_sequence <= $3
  `, [low, high, record.sequence]);
}

export async function replayChatUserDeletion(c: Pick<Client, "query">, userId: string) {
  await c.query("delete from chat_threads where user_low_id=$1 or user_high_id=$1", [userId]);
}

export async function verifyChatReplay(c: Pick<Client, "query">, durableSequence: number) {
  const unverified = await c.query(`
    select 1 from storage_tombstones where kind='private_chat_control' and sequence>$1
    union all select 1 from chat_threads where privacy_sequence>$1
    union all select 1 from chat_blocks where journal_sequence>$1
    union all select 1 from chat_preferences where request_journal_sequence>$1
    union all select 1 from chat_request_cutoffs where journal_sequence>$1
    limit 1
  `, [durableSequence]);
  if (unverified.rowCount) throw new Error("PRIVATE_CHAT_JOURNAL_UNVERIFIED");
}

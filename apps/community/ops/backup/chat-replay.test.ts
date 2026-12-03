import { beforeAll, expect, test } from "bun:test";
import { Client } from "pg";
import { prepareTestQueues } from "../../src/server/testing/test-boss";
import { testDatabaseUrl } from "../../src/server/testing/services";
import { validJournalRecord, type JournalRecord } from "./journal";
import { replayJournal } from "./restore";

beforeAll(prepareTestQueues, 30000);

const at = "2026-12-03T12:00:00.000Z";

function record(sequence: number, payload: unknown): JournalRecord {
  return { sequence, kind: "private_chat_control", userId: null, fileId: null, sha256: null, generation: null,
    createdAt: at, payload } as JournalRecord;
}

async function connect() {
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  return client;
}

async function newUser(client: Client) {
  const id = crypto.randomUUID();
  await client.query('insert into "user"(id,name,email) values($1,$2,$3)', [id, "Chat restore", `${id}@placeholder.invalid`]);
  return id;
}

test("the chat journal accepts privacy identifiers and rejects message or report text", () => {
  const payload = { version: 1, action: "block", actorId: "a", otherUserId: "b" };
  expect(validJournalRecord(record(1, payload))).toBe(true);
  expect(validJournalRecord(record(1, { ...payload, text: "private message" }))).toBe(false);
  expect(validJournalRecord(record(1, { ...payload, evidenceText: "private evidence" }))).toBe(false);
  expect(validJournalRecord(record(1, { ...payload, otherUserId: "a" }))).toBe(false);
});

test("replay applies a block and preserves a rejection when the old snapshot has no thread", async () => {
  const client = await connect();
  try {
    const actor = await newUser(client), other = await newUser(client), oldRequester = await newUser(client);
    const missingThread = crypto.randomUUID();
    const [low, high] = [actor, other].sort();
    const [oldLow, oldHigh] = [actor, oldRequester].sort();
    const { rows: [oldThread] } = await client.query<{ id: string }>(
      "insert into chat_threads(user_low_id,user_high_id,requester_id) values($1,$2,$3) returning id",
      [oldLow, oldHigh, oldRequester],
    );
    const facts = [
      record(100000000, { version: 1, action: "block", actorId: actor, otherUserId: other }),
      record(100000001, { version: 1, action: "reject", threadId: missingThread, actorId: actor, otherUserId: other }),
      record(100000002, { version: 1, action: "reject", threadId: oldThread.id, actorId: actor, otherUserId: oldRequester }),
    ];
    const head = { sequence: 100000002, hash: "a".repeat(64), capturedAt: at };
    await replayJournal(client, facts, head);
    await replayJournal(client, facts, head);
    expect((await client.query("select blocked, journal_sequence::text from chat_blocks where blocker_id=$1 and blocked_id=$2", [actor, other])).rows)
      .toEqual([{ blocked: true, journal_sequence: "100000000" }]);
    expect((await client.query("select journal_sequence::text from chat_request_cutoffs where user_low_id=$1 and user_high_id=$2", [low, high])).rows)
      .toEqual([{ journal_sequence: "100000001" }]);
    expect((await client.query("select id from chat_threads where id=$1", [missingThread])).rows).toEqual([]);
    expect((await client.query("select status, privacy_sequence::text from chat_threads where id=$1", [oldThread.id])).rows)
      .toEqual([{ status: "rejected", privacy_sequence: "100000002" }]);
    await expect(replayJournal(client, [], { ...head, sequence: 100000001 })).rejects.toThrow("PRIVATE_CHAT_JOURNAL_UNVERIFIED");
    await client.query('delete from "user" where id = any($1::text[])', [[actor, other, oldRequester]]);
  } finally {
    await client.end();
  }
});

test("account deletion replay removes restored private messages and report evidence", async () => {
  const client = await connect();
  try {
    const deleted = await newUser(client), peer = await newUser(client);
    const [low, high] = [deleted, peer].sort();
    const { rows: [thread] } = await client.query<{ id: string }>(
      "insert into chat_threads(user_low_id,user_high_id,requester_id,status) values($1,$2,$3,'accepted') returning id",
      [low, high, deleted],
    );
    await client.query("insert into chat_messages(thread_id,sequence,sender_id,text) values($1,1,$2,'private message')", [thread.id, deleted]);
    await client.query(`
      insert into chat_reports(thread_id,message_sequence,reporter_id,reported_user_id,reason,evidence_text,message_created_at)
      values($1,1,$2,$3,'report reason','private message',$4)
    `, [thread.id, peer, deleted, at]);
    const deletion: JournalRecord = {
      sequence: 200000000, kind: "user_deleted", userId: deleted, fileId: null, sha256: null, generation: null, createdAt: at,
    };
    const head = { sequence: 200000001, hash: "b".repeat(64), capturedAt: at };
    const laterBlock = record(head.sequence, { version: 1, action: "block", actorId: peer, otherUserId: deleted });

    await replayJournal(client, [deletion, laterBlock], head);
    expect((await client.query("select 1 from chat_threads where id=$1", [thread.id])).rows).toEqual([]);
    expect((await client.query("select 1 from chat_messages where thread_id=$1", [thread.id])).rows).toEqual([]);
    expect((await client.query("select 1 from chat_reports where thread_id=$1", [thread.id])).rows).toEqual([]);
    expect((await client.query("select 1 from chat_blocks where blocked_id=$1", [deleted])).rows).toEqual([]);
    expect((await client.query('select id from "user" where id = any($1::text[])', [[deleted, peer]])).rows).toEqual([{ id: peer }]);
    await client.query('delete from "user" where id=$1', [peer]);
  } finally {
    await client.end();
  }
});

test("restore keeps a newer unblock and reinstates the latest private request policy", async () => {
  const client = await connect();
  try {
    const actor = await newUser(client), other = await newUser(client);
    const records = [
      record(300000001, { version: 1, action: "block", actorId: actor, otherUserId: other }),
      record(300000002, { version: 1, action: "request_policy", actorId: actor, policy: "all" }),
      record(300000003, { version: 1, action: "unblock", actorId: actor, otherUserId: other }),
      record(300000004, { version: 1, action: "request_policy", actorId: actor, policy: "off" }),
    ];
    const head = { sequence: 300000004, hash: "c".repeat(64), capturedAt: at };
    await replayJournal(client, records, head);
    await replayJournal(client, records.slice(0, 2), head);
    expect((await client.query("select blocked from chat_blocks where blocker_id=$1 and blocked_id=$2", [actor, other])).rows)
      .toEqual([{ blocked: false }]);
    expect((await client.query("select request_policy from chat_preferences where user_id=$1", [actor])).rows)
      .toEqual([{ request_policy: "off" }]);
    await client.query('delete from "user" where id = any($1::text[])', [[actor, other]]);
  } finally {
    await client.end();
  }
});

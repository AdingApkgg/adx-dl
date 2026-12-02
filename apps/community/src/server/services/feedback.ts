import { sql, type SQL } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type {
  DashFeedbackFilter, DashFeedbackPage, FeedbackDetail, FeedbackFilter, FeedbackKind, FeedbackPage,
  FeedbackQueue, FeedbackQueueCounts, FeedbackStatus, FeedbackSummary, FeedbackUpdate, SurveyInput,
  SurveyQuestion, TicketInput,
} from "@/shared/feedback";
import type { Db } from "../db/client";
import type { DbTransaction } from "../storage/contracts";
import { socialPage, withSocialUser } from "./social-page";

type Reader = Db | DbTransaction;
async function rows<T extends Record<string, unknown>>(db: Reader, query: SQL) {
  return (await db.execute<T>(query)).rows;
}

type SummaryRow = {
  id: string; title: string; kind: FeedbackKind; status: FeedbackStatus; hidden: boolean;
  created_at: string; updated_at: string; author_name: string | null; public_id: string | null;
};
const summaryColumns = sql`f.id, f.title, f.kind, f.status, f.hidden, f.created_at::text, f.updated_at::text,
  u.name as author_name, p.public_id::text`;
const authors = sql`left join "user" u on u.id = f.author_id and u.status = 'active'
  left join user_public_ids p on p.user_id = u.id and p.journal_sequence <=
    (select exported_sequence from storage_journal_progress where id = 'global')`;

function summary(row: SummaryRow): FeedbackSummary {
  return {
    id: row.id, title: row.title, kind: row.kind, status: row.status, hidden: row.hidden,
    createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
    author: row.author_name ? { name: row.author_name, publicId: row.public_id } : null,
  };
}

const queueCondition: Record<FeedbackQueue, SQL> = {
  waiting: sql`not f.hidden and f.kind <> 'survey' and f.status = 'open'`,
  "open-surveys": sql`not f.hidden and f.kind = 'survey' and f.status = 'open'`,
  hidden: sql`f.hidden`,
};

function matchesSearch(q: string | undefined) {
  return q ? sql`(strpos(lower(f.title), lower(${q})) > 0 or strpos(lower(f.body), lower(${q})) > 0)` : sql`true`;
}

async function listFeedbackPage(db: Db, filter: FeedbackFilter, admin: boolean, queue?: FeedbackQueue): Promise<FeedbackPage> {
  const { q, kind, status } = filter;
  const scope = ["feedback", admin, q, kind, status];
  if (queue) scope.push(queue);
  const page = socialPage({ cursor: filter.cursor }, JSON.stringify(scope));
  const found = await rows<SummaryRow>(db, sql`
    select ${summaryColumns} from community_feedback f ${authors}
    where (${admin} or not f.hidden)
      ${queue ? sql`and (${queueCondition[queue]})` : sql.empty()}
      ${kind ? sql`and f.kind = ${kind}` : sql.empty()}
      ${status ? sql`and f.status = ${status}` : sql.empty()}
      and ${matchesSearch(q)}
      ${page.cursor ? sql`and (f.created_at, f.id) < (${page.cursor.at}::timestamptz, ${page.cursor.id}::uuid)` : sql.empty()}
    order by f.created_at desc, f.id desc limit ${page.limit + 1}
  `);
  const items = found.slice(0, page.limit).map(summary);
  const last = items.at(-1);
  return { items, nextCursor: last && found.length > page.limit ? page.encode(new Date(last.createdAt), last.id) : null };
}

export function listFeedback(db: Db, filter: FeedbackFilter) {
  return listFeedbackPage(db, filter, false);
}

export async function countFeedbackQueues(db: Db, q?: string): Promise<FeedbackQueueCounts> {
  const [counts] = await rows<FeedbackQueueCounts>(db, sql`
    select count(*)::int as "all",
      count(*) filter (where ${queueCondition.waiting})::int as waiting,
      count(*) filter (where ${queueCondition["open-surveys"]})::int as "open-surveys",
      count(*) filter (where ${queueCondition.hidden})::int as hidden
    from community_feedback f where ${matchesSearch(q)}
  `);
  return counts;
}

export async function listDashFeedback(db: Db, filter: DashFeedbackFilter): Promise<DashFeedbackPage> {
  const page = await listFeedbackPage(db, filter, true, filter.queue);
  const counts = await countFeedbackQueues(db, filter.q);
  return { ...page, counts };
}

export async function readFeedback(db: Db, id: string, viewer: string | null, admin = false): Promise<FeedbackDetail> {
  const [row] = await rows<SummaryRow & { body: string; response: string; revision: number; questions: SurveyQuestion[] }>(db,
    sql`select ${summaryColumns}, f.body, f.response, f.revision, f.questions from community_feedback f ${authors}
      where f.id = ${id}::uuid and (${admin} or not f.hidden)`);
  if (!row) throw new HTTPException(404);
  const ballots = row.kind === "survey" ? await rows<{ ballots: number; question: number | null; choice: number | null; tally: number; answers: number[] | null }>(db, sql`
    with ballots as materialized (select user_id, answers from community_survey_responses where feedback_id = ${id}::uuid),
    totals as (select count(*)::int as ballots, (select answers from ballots where user_id = ${viewer}::text) as answers from ballots)
    select totals.*, tally.* from totals left join lateral (
      select (choice.ordinality - 1)::int as question, choice.answer::int as choice, count(*)::int as tally
      from ballots cross join lateral jsonb_array_elements_text(ballots.answers) with ordinality as choice(answer, ordinality)
      group by 1, 2
    ) tally on true
  `) : [];
  const results = row.questions.map(question => question.options.map(() => 0));
  for (const ballot of ballots) {
    if (ballot.question !== null && ballot.choice !== null) results[ballot.question][ballot.choice] = ballot.tally;
  }
  return {
    ...summary(row), body: row.body, response: row.response, revision: row.revision, questions: row.questions,
    ballots: ballots[0]?.ballots ?? 0, answers: ballots[0]?.answers ?? null, results,
  };
}

export async function createFeedback(db: Db, actor: string, input: TicketInput | SurveyInput) {
  return withSocialUser(db, actor, async tx => {
    const kind = "questions" in input ? "survey" : input.kind;
    if (kind !== "survey") {
      // A retry or concurrent submission of the same visible title returns the existing ticket.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('community_feedback:' || ${kind} || ':' || lower(${input.title}), 0))`);
      const [existing] = await rows<{ id: string }>(tx, sql`select id from community_feedback
        where kind = ${kind} and lower(title) = lower(${input.title}) and not hidden order by created_at desc limit 1`);
      if (existing) return { id: existing.id, existing: true };
    }
    const [row] = await rows<{ id: string }>(tx, sql`insert into community_feedback (author_id, kind, title, body, questions)
      values (${actor}, ${kind}, ${input.title}, ${input.body}, ${JSON.stringify("questions" in input ? input.questions : [])}::jsonb)
      returning id`);
    return { id: row.id, existing: false };
  });
}

export async function updateFeedback(db: Db, actor: string, id: string, input: FeedbackUpdate) {
  return withSocialUser(db, actor, async tx => {
    const [current] = await rows<{ kind: FeedbackKind; revision: number }>(tx, sql`
      select kind, revision from community_feedback where id = ${id}::uuid for update
    `);
    if (!current) throw new HTTPException(404);
    if (current.revision !== input.revision) throw new HTTPException(409);
    if (current.kind === "survey" && !["open", "closed"].includes(input.status)) throw new HTTPException(400);
    await tx.execute(sql`update community_feedback set status = ${input.status}, response = ${input.response},
      hidden = ${input.hidden}, updated_at = clock_timestamp(), revision = revision + 1 where id = ${id}::uuid`);
    return { ok: true as const };
  });
}

export async function answerSurvey(db: Db, actor: string, id: string, answers: number[]) {
  return withSocialUser(db, actor, async tx => {
    const [survey] = await rows<{ status: FeedbackStatus; questions: SurveyQuestion[] }>(tx, sql`
      select status, questions from community_feedback where id = ${id}::uuid and kind = 'survey' and not hidden for share
    `);
    if (!survey) throw new HTTPException(404);
    if (survey.status !== "open") throw new HTTPException(409);
    if (answers.length !== survey.questions.length || answers.some((choice, index) => choice >= survey.questions[index].options.length)) {
      throw new HTTPException(400);
    }
    await tx.execute(sql`insert into community_survey_responses (feedback_id, user_id, answers)
      values (${id}::uuid, ${actor}, ${JSON.stringify(answers)}::jsonb)
      on conflict (feedback_id, user_id) do update set answers = excluded.answers`);
    return { ok: true as const };
  });
}

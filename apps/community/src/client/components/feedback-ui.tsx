import { LocalTime } from "./local-time";
import { Select, Checkbox } from "@/client/components/ui/form-controls";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Textarea } from "@/client/components/ui/textarea";
import { ProgressBar } from "@/client/components/ui/progress";
import { type FormEvent, useId, useRef, useState } from "react";
import { Form, Link, useLocation, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import {
  feedbackKinds, feedbackQueues, feedbackStatuses, surveyInput, type DashFeedbackPage, type FeedbackDetail,
  type FeedbackKind, type FeedbackPage, type FeedbackQueue, type FeedbackQueueCounts, type FeedbackStatus,
} from "@/shared/feedback";
import { getBrowserApi } from "../lib/browser";
import { loginHref } from "../lib/require-user";
import { feedbackApi } from "../queries/feedback";
import { DashEmpty, DashTag, DashViewHeading } from "./dash-ui";
import { useDiscussionTask, useDiscussionUser } from "./discussion-ui";
import { PageTitle, textLinkClass } from "./page-title";

const selectStyle = "min-h-11 w-full rounded-md border bg-background px-3 text-base";
type FeedbackRouteState = { existing?: boolean; listSearch?: string; surveyPublished?: boolean };

function kindLabel(kind: FeedbackKind) {
  return ({ bug: m.feedback_bug, suggestion: m.feedback_suggestion, survey: m.feedback_survey })[kind]();
}
function statusLabel(status: FeedbackStatus) {
  return ({ open: m.feedback_open, planned: m.feedback_planned, in_progress: m.feedback_in_progress,
    resolved: m.feedback_resolved, closed: m.feedback_closed })[status]();
}
function statusClass(status: FeedbackStatus) {
  return ({ open: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
    planned: "bg-violet-500/15 text-violet-800 dark:text-violet-300",
    in_progress: "bg-amber-500/15 text-amber-900 dark:text-amber-300",
    resolved: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-300",
    closed: "bg-muted text-muted-foreground" })[status];
}
function basePath(admin: boolean) { return localizeHref(admin ? "/dash/feedback" : "/feedback"); }
function badges(item: Pick<FeedbackDetail, "status" | "kind" | "hidden">, admin: boolean) {
  if (admin) {
    const tones = { open: "info", planned: "info", in_progress: "warning", resolved: "success", closed: "neutral" } as const;
    return <div className="dash-record-tags">
      <DashTag tone={tones[item.status]}>{statusLabel(item.status)}</DashTag>
      <DashTag>{kindLabel(item.kind)}</DashTag>
      {item.hidden ? <DashTag tone="danger">{m.feedback_hidden()}</DashTag> : null}
    </div>;
  }
  return <div className="flex flex-wrap gap-2 text-base">
    <span className={"rounded-full px-2.5 py-1 font-medium " + statusClass(item.status)}>{statusLabel(item.status)}</span>
    <span className="rounded-full bg-muted px-2.5 py-1 text-muted-foreground">{kindLabel(item.kind)}</span>
    {item.hidden ? <span className="rounded-full bg-destructive/15 px-2.5 py-1">{m.feedback_hidden()}</span> : null}
  </div>;
}
function SignIn() {
  const location = useLocation();
  return <Button asChild variant="outline"><Link to={loginHref(location.pathname + location.search)}>{m.feedback_signin()}</Link></Button>;
}

function FeedbackQueues({ counts, params, base }: { counts: FeedbackQueueCounts; params: URLSearchParams; base: string }) {
  const labels: Record<FeedbackQueue | "all", string> = {
    all: m.discussion_all(),
    waiting: m.feedback_queue_waiting(),
    "open-surveys": m.feedback_queue_surveys(),
    hidden: m.feedback_hidden(),
  };
  const active = params.get("queue") ?? "all";
  return <nav aria-label={m.feedback_queue_label()} className="dash-feedback-queues">
    {(["all", ...feedbackQueues] as const).map(queue => {
      const search = new URLSearchParams();
      const q = params.get("q");
      if (q) search.set("q", q);
      if (queue !== "all") search.set("queue", queue);
      return <Link key={queue} aria-current={active === queue ? "page" : undefined} to={{ pathname: base, search: search.toString() }}>
        <span>{labels[queue]}</span><DashTag tone={active === queue ? "info" : "neutral"}>{counts[queue]}</DashTag>
      </Link>;
    })}
  </nav>;
}

type FeedbackIndexProps = { page: FeedbackPage; admin?: false } | { page: DashFeedbackPage; admin: true };

export function FeedbackIndex(props: FeedbackIndexProps) {
  const { page } = props;
  const admin = props.admin === true;
  const [params] = useSearchParams(), base = basePath(admin);
  const { search } = useLocation();
  const queue = admin ? params.get("queue") : null;
  const ItemHeading = admin ? "h3" : "h2";
  const next = new URLSearchParams(params);
  if (page.nextCursor) next.set("cursor", page.nextCursor);
  return <section className={admin ? "dash-view" : "min-w-0 space-y-5"}>
    {admin ? <DashViewHeading title={m.feedback_title()} description={m.feedback_manage_hint()} count={page.items.length}
      actions={<Button asChild variant="outline"><Link to={basePath(false)}>{m.feedback_public_page()}</Link></Button>} />
      : <header><PageTitle description={m.feedback_hint()}>{m.feedback_title()}</PageTitle></header>}
    {props.admin ? <FeedbackQueues counts={props.page.counts} params={params} base={base} /> : null}
    <Form method="get" action={base} key={params.toString()} className={admin ? "dash-filter" : "community-panel grid gap-3 sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] sm:items-end"}>
      {queue ? <input type="hidden" name="queue" value={queue} /> : null}
      <label className={admin ? "dash-filter-field dash-filter-search" : "grid min-w-0 gap-1 text-base"}>{m.feedback_search()}<Input name="q" maxLength={120} defaultValue={params.get("q") ?? ""} /></label>
      <label className={admin ? "dash-filter-field" : "grid gap-1 text-base"}>{m.feedback_type()}<Select name="kind" className={admin ? undefined : selectStyle} defaultValue={params.get("kind") ?? ""}>
        <option value="">{m.discussion_all()}</option>
        {feedbackKinds.map(kind => <option key={kind} value={kind}>{kindLabel(kind)}</option>)}
      </Select></label>
      <label className={admin ? "dash-filter-field" : "grid gap-1 text-base"}>{m.feedback_status()}<Select name="status" className={admin ? undefined : selectStyle} defaultValue={params.get("status") ?? ""}>
        <option value="">{m.discussion_all()}</option>
        {feedbackStatuses.map(status => <option key={status} value={status}>{statusLabel(status)}</option>)}
      </Select></label>
      <div className={admin ? "dash-filter-actions" : "contents"}><Button type="submit">{m.discussion_apply()}</Button></div>
    </Form>
    <FeedbackComposer admin={admin} />
    {page.items.length ? <ul className={admin ? "dash-record-list" : "grid list-none gap-3 p-0"}>
      {page.items.map(item => <li key={item.id} className={admin ? "dash-record" : "community-panel min-w-0 space-y-2"}>
        {badges(item, admin)}
        <ItemHeading className={admin ? "dash-record-title" : "break-words font-semibold"}><Link className={textLinkClass} to={base + "/" + item.id}
          state={admin ? { listSearch: search } satisfies FeedbackRouteState : undefined}>{item.title}</Link></ItemHeading>
        <p className={admin ? "dash-record-meta" : "text-base text-muted-foreground"}>{item.author?.name ?? m.feedback_anonymous()} · <LocalTime value={item.createdAt} dateOnly /></p>
      </li>)}
    </ul> : admin ? <DashEmpty>{m.feedback_empty()}</DashEmpty> : <p role="status" className="community-empty">{m.feedback_empty()}</p>}
    <div className={admin ? "dash-pagination" : "flex flex-wrap gap-3"}>
      {params.has("cursor") ? <Button asChild variant="outline"><Link to={base + "?" + new URLSearchParams([...params].filter(([key]) => key !== "cursor"))}>{m.feedback_first()}</Link></Button> : null}
      {page.nextCursor ? <Button asChild variant="outline"><Link to={base + "?" + next}>{m.chart_next()}</Link></Button> : null}
    </div>
  </section>;
}

function FeedbackComposer({ admin }: { admin: boolean }) {
  const viewer = useDiscussionUser(), navigate = useNavigate(), task = useDiscussionTask();
  const { search } = useLocation();
  const titleRef = useId(), [title, setTitle] = useState("");
  const [questions, setQuestions] = useState(["question-1"]);
  const [invalid, setInvalid] = useState(false);
  const created = useRef<{ id: string; existing: boolean } | null>(null);
  const base = basePath(admin);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = String(fields.get("body") ?? "");
    const api = feedbackApi(getBrowserApi());
    if (admin) {
      const input = surveyInput.safeParse({ title, body, questions: questions.map(id => ({
        title: fields.get(id), options: String(fields.get(id + "-options")).split("\n").map(line => line.trim()).filter(Boolean),
      })) });
      setInvalid(!input.success);
      if (!input.success) return;
      if (!await task.run(async () => { created.current = await api.survey(input.data); })) return;
    } else {
      const kind = fields.get("kind") === "bug" ? "bug" : "suggestion";
      if (!await task.run(async () => { created.current = await api.ticket({ kind, title, body }); })) return;
    }
    const result = created.current;
    if (result) {
      const state: FeedbackRouteState = admin ? { listSearch: search, surveyPublished: true } : { existing: result.existing };
      void navigate(base + "/" + result.id, { state });
    }
  }
  return <details className={admin ? "dash-section dash-disclosure" : "community-panel"}>
    <summary className="cursor-pointer font-semibold">{admin ? m.feedback_new_survey() : m.feedback_new()}</summary>
    {viewer?.status !== "active" ? <div className="mt-3"><SignIn /></div> :
      <form onSubmit={submit} className={admin ? "dash-disclosure-content" : "mt-4 grid gap-3"}>
        {!admin ? <label className="grid gap-1 text-base sm:max-w-xs">{m.feedback_type()}<Select name="kind" className={selectStyle}>
          <option value="suggestion">{m.feedback_suggestion()}</option><option value="bug">{m.feedback_bug()}</option>
        </Select></label> : null}
        <label className="grid gap-1 text-base" htmlFor={titleRef}>{m.feedback_subject()}
          <Input id={titleRef} required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} />
        </label>
        {!admin && title.trim() ? <Link className={textLinkClass + " text-base"} to={base + "?" + new URLSearchParams({ q: title.trim() })}>{m.feedback_check_duplicate()}</Link> : null}
        <label className="grid gap-1 text-base">{m.feedback_body()}<Textarea name="body" required maxLength={4000} rows={5} /></label>
        {!admin ? <p className="text-base text-muted-foreground">{m.feedback_public_warning()}</p> : questions.map((id, index) => <fieldset className="grid gap-2 rounded-lg border p-3" key={id}>
          <legend className="px-1 text-base">{m.feedback_question({ count: String(index + 1) })}</legend>
          <label className="grid gap-1 text-base">{m.feedback_question_title()}<Input name={id} required maxLength={160} /></label>
          <label className="grid gap-1 text-base">{m.feedback_question_options()}<Textarea name={id + "-options"} required maxLength={968} rows={3} /></label>
          {questions.length > 1 ? <Button type="button" variant="outline" size="sm" className="justify-self-start"
            onClick={() => setQuestions(current => current.filter(key => key !== id))}>{m.feedback_remove_question()}</Button> : null}
        </fieldset>)}
        {invalid ? <p role="alert" className="text-base text-destructive">{m.feedback_invalid_survey()}</p> : null}
        <div className={admin ? "dash-inline-actions" : "flex flex-wrap gap-2"}>
          {admin && questions.length < 8 ? <Button type="button" variant="outline" onClick={() => setQuestions(current => [...current, crypto.randomUUID()])}>{m.feedback_add_question()}</Button> : null}
          <Button type="submit" disabled={task.pending}>{admin
            ? (task.pending ? m.feedback_publishing_survey() : m.feedback_publish_survey())
            : m.feedback_submit()}</Button>
        </div>
        {task.feedback}
      </form>}
  </details>;
}

export function FeedbackEntry({ entry, admin = false }: { entry: FeedbackDetail; admin?: boolean }) {
  const { state } = useLocation();
  const feedbackState = state as FeedbackRouteState | null;
  const [savedEntryId, setSavedEntryId] = useState<string | null>(null);
  const listSearch = admin ? feedbackState?.listSearch : undefined;
  const SectionHeading = admin ? "h3" : "h2";
  return <article className={admin ? "dash-view" : "min-w-0 space-y-5"}>
    <div className={admin ? "dash-inline-actions" : "flex flex-wrap gap-3"}>
      <Link className={textLinkClass} to={{ pathname: basePath(admin), search: listSearch }}>{m.feedback_title()}</Link>
      {admin && !entry.hidden ? <Link className={textLinkClass} to={basePath(false) + "/" + entry.id}>{m.feedback_public_page()}</Link> : null}
    </div>
    {feedbackState?.existing ? <p role="status" className="rounded-lg border p-3">{m.feedback_existing()}</p> : null}
    {admin && entry.kind === "survey" && feedbackState?.surveyPublished
      ? <p role="status" className="rounded-lg border p-3">{m.feedback_survey_published()}</p> : null}
    <header className="space-y-2">
      {badges(entry, admin)}
      {admin ? <DashViewHeading title={entry.title} /> : <PageTitle>{entry.title}</PageTitle>}
      <p className="text-base text-muted-foreground">
        {entry.author?.publicId ? <Link className={textLinkClass} to={localizeHref("/u/" + entry.author.publicId)}>{entry.author.name}</Link>
          : entry.author?.name ?? m.feedback_anonymous()} · <LocalTime value={entry.createdAt} dateOnly />
      </p>
    </header>
    <p className={admin ? "dash-section whitespace-pre-wrap break-words" : "whitespace-pre-wrap break-words"}>{entry.body}</p>
    {entry.response ? <section className={admin ? "dash-section" : "community-panel space-y-2"}>
      <SectionHeading className={admin ? "dash-section-title" : "font-semibold"}>{m.feedback_response()}</SectionHeading>
      <p className="whitespace-pre-wrap break-words">{entry.response}</p>
      <LocalTime className="text-base text-muted-foreground" value={entry.updatedAt} dateOnly />
    </section> : null}
    {entry.kind === "survey" ? <SurveyBallot key={entry.id + JSON.stringify(entry.answers)} entry={entry} admin={admin} /> : null}
    {admin ? <ManageEntry key={entry.id + "/" + entry.revision} entry={entry}
      saved={entry.id === savedEntryId} onSaveState={saved => setSavedEntryId(saved ? entry.id : null)} /> : null}
  </article>;
}

function SurveyBallot({ entry, admin }: { entry: FeedbackDetail; admin: boolean }) {
  const viewer = useDiscussionUser(), task = useDiscussionTask(), refresh = useRevalidator();
  const open = entry.status === "open" && !entry.hidden && !admin;
  const editable = open && viewer?.status === "active";
  const [answers, setAnswers] = useState(() => entry.answers ?? entry.questions.map(() => -1));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await task.run(() => feedbackApi(getBrowserApi()).answer(entry.id, answers))) void refresh.revalidate();
  }
  const SectionHeading = admin ? "h3" : "h2";
  return <form onSubmit={submit} className={admin ? "dash-section" : "community-panel grid gap-4"}>
    <div className="flex flex-wrap items-center justify-between gap-2"><SectionHeading className={admin ? "dash-section-title" : "font-semibold"}>{m.feedback_survey()}</SectionHeading>
      <p className="text-base text-muted-foreground">{m.feedback_ballots({ count: String(entry.ballots) })}</p></div>
    {entry.questions.map((question, index) => <fieldset key={index} className="space-y-2 rounded-lg border p-3">
      <legend className="break-words px-1 font-medium">{question.title}</legend>
      {question.options.map((option, choice) => {
        const count = entry.results[index][choice];
        return <div key={choice} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          {editable ? <label className="flex min-w-0 cursor-pointer items-start gap-2 break-words text-base">
            <input className="mt-0.5" type="radio" name={"question-" + index} required checked={answers[index] === choice}
              onChange={() => setAnswers(current => current.map((value, i) => i === index ? choice : value))} />{option}</label>
            : <span className="break-words text-base">{option}</span>}
          <span className="text-base tabular-nums text-muted-foreground">{m.feedback_option_votes({ count: String(count) })}</span>
          {entry.ballots ? <ProgressBar className="col-span-2" aria-label={option} max={entry.ballots} value={count} /> : null}
        </div>;
      })}
    </fieldset>)}
    {editable ? <div className="flex flex-wrap items-center gap-3">
      <Button disabled={task.pending || answers.some(value => value < 0)}>{entry.answers ? m.feedback_update_vote() : m.feedback_vote()}</Button>
      {entry.answers ? <p role="status" className="text-base text-muted-foreground">{m.feedback_voted()}</p> : null}
    </div> : open ? <div><SignIn /></div> : null}
    {task.feedback}
  </form>;
}

function ManageEntry({ entry, saved, onSaveState }: { entry: FeedbackDetail; saved: boolean; onSaveState: (saved: boolean) => void }) {
  const task = useDiscussionTask(), refresh = useRevalidator();
  const pending = task.pending || refresh.state !== "idle";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    onSaveState(false);
    const fields = new FormData(event.currentTarget);
    const status = fields.get("status") as FeedbackStatus;
    if (await task.run(() => feedbackApi(getBrowserApi()).update(entry.id, {
      revision: entry.revision, status, response: String(fields.get("response") ?? "").trim(), hidden: fields.has("hidden"),
    }))) {
      onSaveState(true);
      void refresh.revalidate();
    }
  }
  const statuses = entry.kind === "survey" ? ["open", "closed"] as const : feedbackStatuses;
  return <form onSubmit={submit} aria-busy={pending} className="dash-section">
    <h3 className="dash-section-title">{m.feedback_manage()}</h3>
    <label className="dash-filter-field sm:max-w-xs">{m.feedback_status()}
      <Select name="status" defaultValue={entry.status} disabled={pending}>
        {statuses.map(status => <option key={status} value={status}>{statusLabel(status)}</option>)}
      </Select>
    </label>
    <label className="grid gap-1 text-base">{m.feedback_response()}<Textarea name="response" maxLength={2000} defaultValue={entry.response} rows={4} disabled={pending} /></label>
    <label className="flex items-center gap-2 text-base"><Checkbox name="hidden" defaultChecked={entry.hidden} disabled={pending} />{m.feedback_hide()}</label>
    <Button type="submit" className="justify-self-start" disabled={pending}>{pending ? m.feedback_saving() : m.feedback_save()}</Button>
    {saved ? <p role="status"><DashTag tone="success">{m.feedback_saved()}</DashTag></p> : null}
    {task.feedback}
  </form>;
}

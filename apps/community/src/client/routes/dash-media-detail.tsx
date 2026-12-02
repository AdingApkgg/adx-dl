import { Alert } from "@astrodx/ui/components/alert";
import { Button } from "@astrodx/ui/components/button";
import { Textarea } from "@astrodx/ui/components/textarea";
import { type FormEvent, useState } from "react";
import { Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { DASH_MEDIA_NOTE_LIMIT, type DashMediaReference } from "@/shared/dash-media";
import { DashEmpty, DashError, DashViewHeading } from "../components/dash-ui";
import { accountErrorRedirect } from "../lib/account-errors";
import { getBrowserApi } from "../lib/browser";
import { loadDash } from "../lib/dash";
import { dashApi } from "../queries/dash";
import type { Route } from "./+types/dash-media-detail";

export { headers, shouldRevalidate } from "../lib/dash";

export async function loader({ context, url, params }: Route.LoaderArgs) {
  const pageParam = url.searchParams.get("page") ?? "";
  const page = /^[1-9][0-9]{0,7}$/u.test(pageParam) ? Number(pageParam) : 1;
  return loadDash(context, url, async api => ({ item: await api.mediaDetail(params.key, page), page }));
}

function MediaNoteForm({ objectKey, initialNote }: { objectKey: string; initialNote: string }) {
  const [note, setNote] = useState(initialNote);
  const [committed, setCommitted] = useState(initialNote);
  const [state, setState] = useState<"idle" | "pending" | "saved" | "error">("idle");
  const pending = state === "pending";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || note.trim() === committed) return;
    setState("pending");
    try {
      const saved = await dashApi(getBrowserApi()).saveMediaNote(objectKey, note.trim());
      setNote(saved.note);
      setCommitted(saved.note);
      setState("saved");
    } catch (error) {
      const target = accountErrorRedirect(error, localizeHref(`/dash/media/${objectKey}`));
      if (target) window.location.assign(target);
      setState("error");
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl border p-4">
      <label className="grid gap-2 text-sm font-medium">
        {m.dash_media_note()}
        <Textarea value={note} maxLength={DASH_MEDIA_NOTE_LIMIT} rows={4} disabled={pending}
          onChange={event => { setNote(event.target.value); setState("idle"); }} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || note.trim() === committed}>
          {pending ? m.dash_submitting() : m.dash_media_note_save()}
        </Button>
        {state === "saved" ? <span role="status" className="text-sm">{m.dash_media_note_saved()}</span> : null}
      </div>
      {state === "error" ? <Alert variant="destructive">{m.dash_media_note_error()}</Alert> : null}
    </form>
  );
}

function usageLabel({ kind, label }: DashMediaReference["uses"][number]) {
  if (kind === "avatar") return `${m.dash_media_avatar()} · ${label}`;
  if (kind === "chart-file") return `${m.dash_media_chart_file()} · ${label}`;
  const role = label === "audio" ? m.chart_audio() : label === "cover" ? m.chart_cover() : "maidata.txt";
  return `${m.dash_media_preview()} · ${role}`;
}

export default function DashMediaDetail({ loaderData }: Route.ComponentProps) {
  const { item, page } = loaderData;
  const base = localizeHref(`/dash/media/${item.key}`);
  const location = useLocation();
  const returnSearch = (location.state as { returnSearch?: unknown } | null)?.returnSearch;
  const library = localizeHref("/dash/media") + (typeof returnSearch === "string" && returnSearch.startsWith("?") ? returnSearch : "");
  return (
    <section className="space-y-4">
      <Button asChild variant="outline" size="sm">
        <Link to={library}>{m.dash_media_back()}</Link>
      </Button>
      <DashViewHeading title={m.dash_media_references()} description={item.name}
        count={item.referenceCount} />
      <MediaNoteForm key={item.key} objectKey={item.key} initialNote={item.note} />
      {item.references.length ? (
        <ul className="grid list-none gap-3 p-0">
          {item.references.map((reference, index) => (
            <li key={`${reference.kind}/${reference.publicId ?? index}`} className="grid gap-2 rounded-xl border p-4">
              <h3 className="break-words text-sm font-semibold">
                {reference.publicId ? (
                  <Link className="hover:underline"
                    to={localizeHref(`/${reference.kind === "chart" ? "charts" : "u"}/${reference.publicId}`)}>
                    {reference.name}
                  </Link>
                ) : reference.name}
              </h3>
              <ul className="grid list-none gap-1 p-0 text-sm text-muted-foreground">
                {reference.uses.map(use => (
                  <li key={`${use.kind}/${use.label}`} className="break-all">{usageLabel(use)}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : <DashEmpty>{m.dash_media_empty()}</DashEmpty>}
      {page > 1 || item.hasNext ? (
        <nav aria-label={m.dash_pagination()} className="flex flex-wrap items-center gap-3">
          {page > 1 ? <Button asChild variant="outline" size="sm">
            <Link to={page === 2 ? base : `${base}?page=${page - 1}`} state={location.state}>{m.chart_previous()}</Link>
          </Button> : null}
          <span className="text-sm text-muted-foreground">{m.dash_media_page({ page: String(page) })}</span>
          {item.hasNext ? <Button asChild variant="outline" size="sm">
            <Link to={`${base}?page=${page + 1}`} state={location.state}>{m.chart_next()}</Link>
          </Button> : null}
        </nav>
      ) : null}
    </section>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <DashError error={error} />;
}

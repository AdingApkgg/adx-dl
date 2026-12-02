import { Alert } from "@astrodx/ui/components/alert";
import { Button } from "@astrodx/ui/components/button";
import { dehydrate, HydrationBoundary, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { queryClientContext } from "@/shared/router-context";
import { archiveDraft, type LocalChartDraft } from "../author/local-draft";
import { addLocalDrafts } from "../author/local-drafts-db";
import { LocalDraftFiles, packDraftFile } from "../components/local-draft-files";
import { LocalDraftList } from "../components/local-draft-list";
import { PageTitle, textLinkClass } from "../components/page-title";
import { LoadingState } from "../components/ui-states";
import { IMPORT_BYTES, type ImportSelection, selectionInfo } from "../imports/model";
import { getRenderApi } from "../lib/browser";
import { chartErrorMessage } from "../lib/chart-errors";
import { requireUser } from "../lib/require-user";
import { useHydrated } from "../lib/use-hydrated";
import { localDraftsKey } from "../queries/local-drafts";
import { meQuery } from "../queries/me";
import type { Route } from "./+types/imports";

export async function loader({ context, url }: Route.LoaderArgs) {
  const me = await requireUser(context, url);
  return { actor: me.id, dehydratedState: dehydrate(context.get(queryClientContext)) };
}
export function meta() { return [{ title: `${m.author_imports()} - ${m.site_name()}` }, { name: "robots", content: "noindex" }]; }
export default function Imports({ loaderData }: Route.ComponentProps) {
  return <HydrationBoundary state={loaderData.dehydratedState}><ImportPlan key={loaderData.actor} actor={loaderData.actor} /></HydrationBoundary>;
}
function ImportPlan({ actor }: { actor: string }) {
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const hydrated = useHydrated();
  const client = useQueryClient();
  const [drafts, setDrafts] = useState<LocalChartDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState(false);
  const active = useRef<AbortController | null>(null);
  const allowed = me?.id === actor && me.status === "active";
  useEffect(() => () => active.current?.abort(), [allowed]);
  if (!allowed) return me === undefined ? <LoadingState label={m.ui_route_loading()} /> : null;

  async function add(selections: ImportSelection[]) {
    await run(async signal => {
      if (drafts.length + selections.length > 10 || drafts.reduce((sum, draft) => sum + (draft.file?.size ?? 0), 0) + selections.reduce((sum, selection) => sum + selectionInfo(selection).rawSize, 0) > IMPORT_BYTES) {
        throw Error("BATCH_LIMIT");
      }
      const next: LocalChartDraft[] = [];
      for (const selection of selections) next.push(archiveDraft(await packDraftFile(selection, signal)));
      if (!signal.aborted) setDrafts(current => [...current, ...next]);
    });
  }
  async function save() {
    await run(async signal => {
      await addLocalDrafts(actor, drafts);
      if (signal.aborted) return;
      void client.invalidateQueries({ queryKey: localDraftsKey(actor) });
      setDrafts([]);
      setSaved(true);
    });
  }
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const operation = new AbortController();
    active.current = operation;
    setBusy(true);
    setSaved(false);
    setError(undefined);
    try { await task(operation.signal); }
    catch (failure) { if (!operation.signal.aborted) setError(failure); }
    finally {
      active.current = null;
      if (!operation.signal.aborted) setBusy(false);
    }
  }
  return <main className="community-author-page space-y-6">
    <PageTitle description={m.local_chart_draft_hint()}>{m.author_imports()}</PageTitle>
    <nav className="flex flex-wrap gap-3"><Link className={textLinkClass} to={localizeHref("/me/workbench")}>{m.author_workbench()}</Link><Link className={textLinkClass} to={localizeHref("/me/charts/new")}>{m.chart_new()}</Link></nav>
    <section className="community-panel space-y-4" aria-label={m.author_imports()}>
      <LocalDraftFiles disabled={!hydrated || busy} multiple onSelect={selections => void add(selections)} />
      {error ? <Alert variant="destructive" role="alert">{error instanceof Error && error.message === "BATCH_LIMIT" ? m.local_chart_draft_batch_limit() : error instanceof DOMException ? m.local_chart_draft_storage_error() : chartErrorMessage(error)}</Alert> : null}
      {saved ? <p role="status">{m.local_chart_draft_saved()}</p> : null}
      {drafts.length ? <ul className="space-y-2">{drafts.map(draft => <li className="flex items-center justify-between gap-2" key={draft.id}>
        <span className="break-all text-sm">{draft.file?.name}</span><Button type="button" variant="outline" disabled={busy} onClick={() => setDrafts(current => current.filter(row => row.id !== draft.id))}>{m.author_remove()}</Button>
      </li>)}</ul> : null}
      <p className="text-xs text-muted-foreground">{m.author_total()}: {drafts.length} / 10 · {(drafts.reduce((sum, draft) => sum + (draft.file?.size ?? 0), 0) / 1048576).toFixed(2)} / 256 MiB</p>
      <Button type="button" disabled={busy || !drafts.length} onClick={() => void save()}>{m.local_chart_draft_save()}</Button>
    </section>
    <LocalDraftList actor={actor} />
  </main>;
}

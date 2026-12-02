import { Alert } from "@astrodx/ui/components/alert";
import { Button } from "@astrodx/ui/components/button";
import { ConfirmationDialog } from "@astrodx/ui/components/confirmation-dialog";
import { toast } from "@astrodx/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { useBeforeUnload, useBlocker, useLocation, useNavigate } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import type { ChartDto } from "@/shared/charts";
import { archiveDraft, type DraftFields, draftPublishInput, type LocalChartDraft } from "../author/local-draft";
import { removeLocalDraft, saveLocalDraft } from "../author/local-drafts-db";
import type { ImportSelection } from "../imports/model";
import { accountErrorRedirect } from "../lib/account-errors";
import { getBrowserApi } from "../lib/browser";
import { chartErrorMessage } from "../lib/chart-errors";
import { localDraftQuery, localDraftsKey, publishLocalDraft } from "../queries/local-drafts";
import { refreshMe } from "../queries/me";
import { LocalDraftFiles, packDraftFile } from "./local-draft-files";

export function LocalDraftEditor({ ownerId, initial, chart }: { ownerId: string; initial: LocalChartDraft; chart?: ChartDto }) {
  const fieldId = useId();
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"packing" | "saving" | "publishing" | "deleting" | null>(null);
  const [confirm, setConfirm] = useState<"publish" | "delete" | null>(null);
  const [error, setError] = useState<unknown>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const blocker = useBlocker(dirty && busy !== "saving" && busy !== "deleting");
  useBeforeUnload(event => { if (dirty) event.preventDefault(); });
  const changed = draft.target && chart && draft.target.expectedRevision !== chart.revision;
  const canPublish = Boolean(draft.file && draft.fields.title.trim() && draft.revision && !dirty && (!changed || draft.submitted));
  const locked = Boolean(busy || draft.submitted);

  function update<K extends keyof LocalChartDraft>(key: K, value: LocalChartDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setDirty(true);
    setError(undefined);
  }

  async function run(action: NonNullable<typeof busy>, task: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const operation = new AbortController();
    active.current = operation;
    setBusy(action);
    setError(undefined);
    try { await task(operation.signal); }
    catch (failure) {
      if (operation.signal.aborted) return;
      const redirect = accountErrorRedirect(failure, `${location.pathname}${location.search}`);
      if (redirect) window.location.assign(redirect);
      else setError(failure);
    } finally {
      active.current = null;
      if (!operation.signal.aborted) setBusy(null);
    }
  }

  function choose(selections: ImportSelection[]) {
    const selection = selections[0];
    if (!selection) return;
    void run("packing", async signal => {
      const file = await packDraftFile(selection, signal);
      if (signal.aborted) return;
      setDraft(archiveDraft(file, draft));
      setDirty(true);
    });
  }

  async function persist(value: LocalChartDraft) {
    const saved = await saveLocalDraft(ownerId, value);
    setDraft(saved);
    client.setQueryData(localDraftQuery(ownerId, saved.id).queryKey, saved);
    void client.invalidateQueries({ queryKey: [...localDraftsKey(ownerId), "list"] });
    return saved;
  }

  function save() {
    void run("saving", async signal => {
      const saved = await persist(draft);
      if (signal.aborted) return;
      setDirty(false);
      if (!draft.revision) await navigate(localizeHref(`/me/charts/new?draft=${saved.id}`), { replace: true });
    });
  }

  function publish() {
    setConfirm(null);
    void run("publishing", async signal => {
      draftPublishInput(draft);
      const me = await refreshMe(client, getBrowserApi());
      if (signal.aborted) return;
      if (me?.id !== ownerId || me.status !== "active") throw new ApiError(401, "UNAUTHORIZED", "Account changed");
      const submitted = draft.submitted ? draft : await persist({ ...draft, submitted: true });
      if (signal.aborted) return;
      let result: Awaited<ReturnType<typeof publishLocalDraft>>;
      try { result = await publishLocalDraft(ownerId, submitted, signal); }
      catch (failure) {
        if (signal.aborted) return;
        // A known validation or revision failure can be edited. An uncertain outcome must replay the same input.
        if (failure instanceof ApiError && ([400, 404, 413, 415, 422].includes(failure.status) || failure.code === "CHART_CHANGED")) {
          await persist({ ...submitted, submitted: false });
          if (submitted.target && failure.code === "CHART_CHANGED") {
            void client.invalidateQueries({ queryKey: ["me", "author-chart", ownerId, submitted.target.chartId] });
          }
        }
        throw failure;
      }
      if (signal.aborted) return;
      try { await removeLocalDraft(ownerId, submitted); }
      catch { toast.error(m.local_chart_draft_storage_error()); }
      void client.invalidateQueries({ queryKey: localDraftsKey(ownerId) });
      void client.invalidateQueries({ queryKey: ["me", "author-workbench", ownerId] });
      void client.invalidateQueries({ queryKey: ["me", "author-chart", ownerId, result.id] });
      toast.success(m.chart_publication_saved());
      await navigate(localizeHref(`/me/charts/${result.id}#publication`), { replace: true });
    });
  }

  function discard() {
    setConfirm(null);
    void run("deleting", async signal => {
      if (draft.revision) await removeLocalDraft(ownerId, draft);
      if (signal.aborted) return;
      void client.invalidateQueries({ queryKey: localDraftsKey(ownerId) });
      await navigate(localizeHref("/me/workbench"), { replace: true });
    });
  }

  const fields = [
    ["title", m.chart_title_label(), 240, 0],
    ["artist", m.chart_artist_label(), 240, 0],
    ["description", m.chart_metadata_description(), 4000, 5],
    ["credits", m.chart_metadata_credits(), 2000, 3],
    ["aliases", m.discovery_aliases(), 2048, 3],
    ["tags", m.chart_metadata_tags(), 2048, 3],
    ["releaseNote", m.local_chart_draft_release_note(), 2000, 3],
  ] as const;
  const errorText = error instanceof Error && error.message === "LOCAL_DRAFT_CHANGED" ? m.local_chart_draft_conflict()
    : error instanceof DOMException && error.name !== "AbortError" ? m.local_chart_draft_storage_error() : chartErrorMessage(error);
  return <section className="community-panel space-y-5" aria-label={m.local_chart_drafts()}>
    <fieldset disabled={locked} className="min-w-0 space-y-4">
      <legend className="community-section-title">{m.chart_metadata_heading()}</legend>
      {fields.map(([field, label, maxLength, rows]) => {
        const properties = { id: `${fieldId}-${field}`, value: draft.fields[field], maxLength, className: "mt-1 block w-full rounded border p-2", onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update("fields", { ...draft.fields, [field]: event.target.value } satisfies DraftFields) };
        return <label htmlFor={properties.id} className="block" key={field}>{label}{rows ? <textarea {...properties} rows={rows} /> : <input {...properties} />}</label>;
      })}
    </fieldset>
    <LocalDraftFiles disabled={locked} onSelect={choose} />
    {draft.file ? <p className="break-all text-sm">{draft.file.name} · {(draft.file.size / 1048576).toFixed(2)} MiB</p> : null}
    {error ? <Alert variant="destructive" role="alert">{errorText}</Alert> : null}
    {draft.submitted && busy !== "publishing" ? <Alert role="status">{m.local_chart_draft_publish_retry()}</Alert> : null}
    {changed && !draft.submitted ? <Alert role="status">{m.chart_error_changed()}<Button type="button" variant="outline" disabled={locked} onClick={() => update("target", { chartId: chart.id, expectedRevision: chart.revision })}>{m.author_reconfirm()}</Button></Alert> : null}
    {busy === "packing" || busy === "publishing" || draft.revision && !dirty ? <p role="status">{busy === "packing" ? m.chart_packing() : busy === "publishing" ? m.local_chart_draft_publishing() : m.local_chart_draft_saved()}</p> : null}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={locked || !dirty} onClick={save}>{m.local_chart_draft_save()}</Button>
      <Button type="button" disabled={Boolean(busy) || !canPublish} onClick={() => setConfirm("publish")}>{m.chart_publication()}</Button>
      {draft.revision ? <Button type="button" variant="ghost" disabled={Boolean(busy)} onClick={() => setConfirm("delete")}>{m.local_chart_draft_delete()}</Button> : null}
    </div>
    <ConfirmationDialog open={confirm !== null} onOpenChange={open => { if (!open) setConfirm(null); }} title={confirm === "delete" ? m.local_chart_draft_delete() : m.chart_publication_confirm()} description={confirm === "delete" ? m.local_chart_draft_delete_hint() : m.local_chart_draft_publish_hint()} confirmLabel={confirm === "delete" ? m.chart_delete() : m.chart_publication_confirm()} cancelLabel={m.dash_cancel()} pending={Boolean(busy)} onConfirm={confirm === "delete" ? discard : publish} />
    <ConfirmationDialog open={blocker.state === "blocked"} onOpenChange={open => { if (!open && blocker.state === "blocked") blocker.reset(); }} title={m.chart_metadata_unsaved()} description={m.chart_metadata_unsaved()} confirmLabel={m.chart_metadata_leave()} cancelLabel={m.dash_cancel()} pending={false} onConfirm={() => { if (blocker.state === "blocked") blocker.proceed(); }} />
  </section>;
}

import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { Input } from "@/client/components/ui/input";
import { Textarea } from "@/client/components/ui/textarea";
import { toast } from "@/client/components/ui/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { Link, useBeforeUnload, useBlocker, useLocation, useNavigate } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import type { ChartDto } from "@/shared/charts";
import { archiveDraft, type DraftFields, draftPublishInput, type LocalChartDraft } from "../author/local-draft";
import { blankStudio, fieldValue, type StudioDocument } from "../author/studio-document";
import { removeLocalDraft, saveLocalDraft } from "../author/local-drafts-db";
import type { ImportSelection } from "../imports/model";
import { accountErrorRedirect } from "../lib/account-errors";
import { errorCodeOf } from "../lib/auth-errors";
import { getBrowserApi } from "../lib/browser";
import { chartErrorMessage } from "../lib/chart-errors";
import { inspectLocalChart } from "../lib/local-chart-inspection";
import { localDraftQuery, localDraftsKey, type LocalDraftPublishProgress, publishLocalDraft } from "../queries/local-drafts";
import { refreshMe } from "../queries/me";
import { PageTitle } from "./page-title";
import { ArrowLeftIcon } from "./ui/icons";
import { LocalDraftFiles, packDraftFile } from "./local-draft-files";
import { LocalDraftPreview, localDraftPreviewId } from "./local-draft-preview";

const SimaiStudio = lazy(() => import("./simai-studio"));

export function DraftPageHeader({ replacing, studio }: { replacing: boolean; studio: boolean }) {
  const back = <Link to={localizeHref("/me/workbench")} className="community-inline-action justify-start">
    <ArrowLeftIcon aria-hidden="true" className="size-4" />{m.author_workbench()}
  </Link>;
  if (studio) return <header className="flex flex-wrap items-center justify-between gap-2">
    <PageTitle>{m.studio_open()}</PageTitle>
    {back}
  </header>;
  return <header className="community-draft-page-header">
    {back}
    <PageTitle description={m.ui_author_draft_intro()}>{replacing ? m.local_chart_draft_replace() : m.chart_new()}</PageTitle>
  </header>;
}

function draftErrorMessage(error: unknown) {
  if (error instanceof Error && error.message === "LOCAL_DRAFT_CHANGED") return m.local_chart_draft_conflict();
  if (error instanceof DOMException && error.name !== "AbortError") return m.local_chart_draft_storage_error();
  const code = errorCodeOf(error);
  if (code === "STUDIO_EXTRA_FILES") return m.studio_extra_files();
  if (code === "CHART_PACKAGE_INVALID" || code === "CHART_ARCHIVE_UNSUPPORTED") return m.ui_author_archive_invalid();
  if (code === "CHART_DIRECT_UPLOAD_FAILED") return m.ui_author_draft_upload_failed();
  if (code === "CHART_BACKUP_WAIT_EXPIRED") return m.ui_author_draft_backup_timeout();
  return chartErrorMessage(error);
}

function publishStatus(progress: LocalDraftPublishProgress) {
  switch (progress.phase) {
    case "unpacking": return m.ui_author_draft_unpacking();
    case "planning": return m.ui_author_draft_check_storage();
    case "waiting": return m.ui_author_draft_backup_wait();
    case "uploading": return m.ui_author_draft_upload_files({ completed: progress.completed, total: progress.total });
    case "verifying": return m.ui_author_draft_verify();
  }
}

export function LocalDraftEditor({ ownerId, initial, chart, startStudio }: { ownerId: string; initial: LocalChartDraft; chart?: ChartDto; startStudio?: boolean }) {
  const fieldId = useId();
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<LocalChartDraft>(() => startStudio && !initial.submitted && !initial.file
    ? { ...initial, studio: blankStudio(initial.fields.title, initial.fields.artist) } : initial);
  const [fileRevision, setFileRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"packing" | "saving" | "publishing" | "deleting" | null>(null);
  const [publicationProgress, setPublicationProgress] = useState<LocalDraftPublishProgress>({ phase: "unpacking" });
  const [confirm, setConfirm] = useState<"publish" | "delete" | null>(null);
  const [error, setError] = useState<string | undefined>(() => {
    const previous = location.state?.localDraftError;
    return typeof previous === "string" ? previous : undefined;
  });
  const [fileError, setFileError] = useState<string>();
  const intentionalNavigation = useRef(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    !intentionalNavigation.current && (dirty || busy === "publishing") &&
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );
  useBeforeUnload(event => { if (dirty || busy === "publishing") event.preventDefault(); });
  const changed = draft.target && chart && draft.target.expectedRevision !== chart.revision;
  const hasTitle = Boolean(draft.fields.title.trim());
  const canPublish = Boolean(!draft.studio && draft.file && hasTitle && (!changed || draft.submitted));
  const locked = Boolean(busy || draft.submitted);

  function update<K extends keyof LocalChartDraft>(key: K, value: LocalChartDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setDirty(true);
    setError(undefined);
    if (key === "file") setFileError(undefined);
  }

  async function run(action: NonNullable<typeof busy>, task: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const operation = new AbortController();
    active.current = operation;
    setBusy(action);
    setError(undefined);
    if (action === "packing") setFileError(undefined);
    try { await task(operation.signal); }
    catch (failure) {
      if (operation.signal.aborted) return;
      const redirect = accountErrorRedirect(failure, `${location.pathname}${location.search}`);
      if (redirect) window.location.assign(redirect);
      else if (action === "packing") setFileError(draftErrorMessage(failure));
      else setError(draftErrorMessage(failure));
    } finally {
      active.current = null;
      if (!operation.signal.aborted) setBusy(null);
    }
  }

  function openStudio() {
    if (!draft.file) {
      update("studio", blankStudio(draft.fields.title, draft.fields.artist));
      return;
    }
    const file = draft.file;
    void run("packing", async signal => {
      const { readStudioArchive } = await import("../author/studio-files");
      const studio = await readStudioArchive(file, signal);
      if (!signal.aborted) update("studio", studio);
    });
  }

  function applyStudio(file: File, studio: StudioDocument) {
    const title = fieldValue(studio.source, "title").trim();
    const artist = fieldValue(studio.source, "artist").trim();
    setDraft(current => archiveDraft(file, current, { title, artist }));
    setFileRevision(revision => revision + 1);
    setDirty(true);
    setError(undefined);
    setFileError(undefined);
    requestAnimationFrame(() => document.getElementById("local-draft-details")?.scrollIntoView?.({ block: "nearest" }));
  }

  function choose(selections: ImportSelection[]) {
    const selection = selections[0];
    if (!selection) return;
    void run("packing", async signal => {
      const file = await packDraftFile(selection, signal);
      const next = archiveDraft(file, draft);
      const metadata = await inspectLocalChart(file, signal);
      if (signal.aborted) return;
      setDraft(archiveDraft(file, draft, { title: metadata.title || next.fields.title, artist: metadata.artist }));
      setFileRevision(revision => revision + 1);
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

  async function replaceLocation(path: string, state?: { localDraftError: string }) {
    intentionalNavigation.current = true;
    try { await navigate(localizeHref(path), { replace: true, state }); }
    finally { intentionalNavigation.current = false; }
  }

  function save() {
    void run("saving", async signal => {
      const saved = await persist(draft);
      if (signal.aborted) return;
      setDirty(false);
      if (!new URLSearchParams(location.search).has("draft")) await replaceLocation(`/me/charts/new?draft=${saved.id}`);
    });
  }

  function publish() {
    setConfirm(null);
    void run("publishing", async signal => {
      setPublicationProgress({ phase: "unpacking" });
      draftPublishInput(draft);
      const me = await refreshMe(client, getBrowserApi());
      if (signal.aborted) return;
      if (me?.id !== ownerId || me.status !== "active") throw new ApiError(401, "UNAUTHORIZED", "Account changed");
      const submitted = draft.submitted ? draft : await persist({ ...draft, submitted: true });
      if (signal.aborted) return;
      setDirty(false);
      let result: Awaited<ReturnType<typeof publishLocalDraft>>;
      try { result = await publishLocalDraft(ownerId, submitted, signal, setPublicationProgress); }
      catch (failure) {
        if (signal.aborted) return;
        // A known validation or revision failure can be edited. An uncertain outcome must replay the same input.
        if (failure instanceof ApiError && ([400, 404, 413, 415, 422].includes(failure.status) || failure.code === "CHART_CHANGED")) {
          await persist({ ...submitted, submitted: false });
          if (submitted.target && failure.code === "CHART_CHANGED") {
            void client.invalidateQueries({ queryKey: ["me", "author-chart", ownerId, submitted.target.chartId] });
          }
        }
        // A first publication also created a local draft. Give it a reloadable URL.
        if (!new URLSearchParams(location.search).has("draft") && !accountErrorRedirect(failure, `${location.pathname}${location.search}`)) {
          // The first save can keep this editor mounted. Also pass the error to a replacement instance.
          const message = draftErrorMessage(failure);
          setError(message);
          await replaceLocation(`/me/charts/new?draft=${submitted.id}`, { localDraftError: message });
          return;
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
      await replaceLocation(`/me/charts/${result.id}#publication`);
    });
  }

  function discard() {
    setConfirm(null);
    void run("deleting", async signal => {
      if (draft.revision) await removeLocalDraft(ownerId, draft);
      if (signal.aborted) return;
      void client.invalidateQueries({ queryKey: localDraftsKey(ownerId) });
      await replaceLocation("/me/workbench");
    });
  }

  function reviewPublication() {
    try {
      draftPublishInput(draft);
      setError(undefined);
      setConfirm("publish");
    } catch (failure) {
      setError(draftErrorMessage(failure));
    }
  }

  function renderField(
    field: keyof DraftFields, label: string, maxLength: number, rows?: number, required = false,
  ) {
    const id = `${fieldId}-${field}`;
    const props = {
      id,
      value: draft.fields[field],
      maxLength,
      className: "w-full min-w-0",
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        update("fields", { ...draft.fields, [field]: event.target.value }),
    };
    return <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-base font-medium">{label}</label>
      {rows ? <Textarea {...props} rows={rows} /> : <Input {...props} required={required} />}
    </div>;
  }

  const status = busy === "publishing" ? publishStatus(publicationProgress)
    : busy === "saving" ? m.ui_author_draft_saving()
      : !busy && draft.revision && !dirty ? m.local_chart_draft_saved()
        : dirty ? m.ui_author_draft_unsaved() : null;
  const previewFile = busy === "packing" ? null : draft.file;
  const readinessHint = !draft.file ? m.ui_author_draft_need_file() : !hasTitle ? m.ui_author_draft_need_title() : null;
  return <>
    {(!draft.studio || draft.submitted) && <DraftPageHeader replacing={!!draft.target} studio={false} />}
    {draft.studio && !draft.submitted ? <Suspense fallback={<p role="status">{m.ui_route_loading()}</p>}>
      <SimaiStudio value={draft.studio} onChange={value => update("studio", value)} onApply={applyStudio}
        onCancel={() => update("studio", undefined)} onSave={save} locked={locked}
        status={status} error={error} dirty={dirty} />
    </Suspense> : <div className="community-draft-layout">
    <div className="community-draft-content">
      <section id="local-draft-source" className="community-draft-panel" aria-labelledby="local-draft-source-title"
        aria-busy={busy === "packing"}>
        <div className="community-draft-panel-heading">
          <h2 id="local-draft-source-title" className="community-section-title">{m.ui_author_draft_source()}</h2>
          <Link to={localizeHref("/help/upload")} className="community-inline-action">{m.chart_upload_help()}</Link>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" disabled={locked} onClick={openStudio}>
            {draft.file ? m.studio_edit() : m.studio_open()}
          </Button>
          <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">{m.studio_entry_hint()}</p>
        </div>
        <LocalDraftFiles disabled={locked} onSelect={choose} selectedFile={draft.file}
          onRemoveFile={() => update("file", null)} />
        {busy === "packing" ? <p className="text-base text-muted-foreground" role="status">{m.ui_author_draft_checking()}</p> : null}
        {fileError ? <Alert variant="destructive" role="alert">{fileError}</Alert> : null}
        {previewFile ? <a href={`#${localDraftPreviewId}`} className="community-inline-action justify-self-start px-0">
          {m.ui_author_draft_preview_title()}
        </a> : null}
      </section>

      <section id="local-draft-details" className="community-draft-panel" aria-labelledby="local-draft-details-title">
        <h2 id="local-draft-details-title" className="community-section-title">{m.ui_author_draft_details()}</h2>
        <fieldset disabled={locked} className="min-w-0 space-y-4">
          <div className="community-draft-basics">
            {renderField("title", m.chart_title_label(), 240, undefined, true)}
            {renderField("artist", m.chart_artist_label(), 240)}
          </div>
          <details id="local-draft-extra" className="community-draft-extra">
            <summary>{m.ui_author_draft_extra()}</summary>
            <div className="community-draft-extra-fields">
              {renderField("description", m.chart_metadata_description(), 4000, 4)}
              {renderField("credits", m.chart_metadata_credits(), 2000, 3)}
              {renderField("aliases", m.discovery_aliases(), 2048, 3)}
              {renderField("tags", m.chart_metadata_tags(), 2048, 3)}
              {renderField("releaseNote", m.local_chart_draft_release_note(), 2000, 3)}
              <p className="text-base text-muted-foreground">{m.ui_author_draft_lines()}</p>
            </div>
          </details>
        </fieldset>
      </section>
      {previewFile ? <LocalDraftPreview key={fileRevision} draftId={draft.id} file={previewFile} /> : null}
    </div>

    <section className="community-draft-panel community-draft-actions" aria-labelledby="local-draft-actions-title">
      <h2 id="local-draft-actions-title" className="community-section-title">{m.chart_publication()}</h2>
      {readinessHint ? <a href={!draft.file ? "#local-draft-source" : `#${fieldId}-title`} className="community-inline-action justify-start">
        {readinessHint}
      </a> : null}
      <p className="text-base text-muted-foreground">{m.ui_author_draft_publish_boundary()}</p>
      {error ? <Alert variant="destructive" role="alert">{error}</Alert> : null}
      {draft.submitted && busy !== "publishing" ? <Alert role="status">{m.local_chart_draft_publish_retry()}</Alert> : null}
      {changed && !draft.submitted ? <Alert role="status">
        {m.chart_error_changed()}
        <Button type="button" variant="outline" disabled={locked} onClick={() => update("target", { chartId: chart.id, expectedRevision: chart.revision })}>{m.author_reconfirm()}</Button>
      </Alert> : null}
      {status ? <p className="text-base" role="status">{status}</p> : null}
      <div className="community-draft-command-list">
        <Button type="button" disabled={Boolean(busy) || !canPublish} onClick={reviewPublication}>{m.chart_publication()}</Button>
        <Button type="button" variant="outline" disabled={locked || !dirty} onClick={save}>{m.local_chart_draft_save()}</Button>
        {draft.revision ? <Button type="button" variant="ghost" disabled={Boolean(busy)} onClick={() => setConfirm("delete")}>{m.local_chart_draft_delete()}</Button> : null}
      </div>
    </section>

    </div>}

    <ConfirmationDialog open={confirm !== null} onOpenChange={open => { if (!open) setConfirm(null); }}
      title={confirm === "delete" ? m.local_chart_draft_delete() : m.chart_publication_confirm()}
      description={confirm === "delete" ? m.local_chart_draft_delete_hint() : m.local_chart_draft_publish_hint()}
      confirmLabel={confirm === "delete" ? m.chart_delete() : m.chart_publication_confirm()}
      cancelLabel={m.dash_cancel()} pending={Boolean(busy)} destructive={confirm === "delete"}
      onConfirm={confirm === "delete" ? discard : publish}>
      {confirm === "publish" && draft.file ? <dl className="community-draft-review">
        <div><dt>{m.chart_title_label()}</dt><dd>{draft.fields.title.trim()}</dd></div>
        <div><dt>{m.ui_author_draft_source()}</dt><dd>{draft.file.name}</dd></div>
      </dl> : null}
    </ConfirmationDialog>
    <ConfirmationDialog open={blocker.state === "blocked"} onOpenChange={open => { if (!open && blocker.state === "blocked") blocker.reset(); }}
      title={busy === "publishing" ? m.local_chart_draft_publishing() : m.chart_metadata_unsaved()}
      description={busy === "publishing" ? m.ui_author_draft_leave_pending() : m.chart_metadata_unsaved()}
      confirmLabel={m.chart_metadata_leave()} cancelLabel={m.dash_cancel()} pending={false}
      onConfirm={() => { if (blocker.state === "blocked") blocker.proceed(); }} />
  </>;
}

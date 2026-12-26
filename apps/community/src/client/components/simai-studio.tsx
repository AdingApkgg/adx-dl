import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";
import { CHART_AUDIO_ACCEPT } from "@/shared/chart-audio";
import type { ChartDifficulty } from "@/shared/charts";
import { cellAtChartTime, cellAtOffset, trackAtOffset } from "../author/studio-analysis";
import { addDifficulty, type Edit, fieldValue, setField, slots, type StudioDocument } from "../author/studio-document";
import { packStudioArchive, readStudioArchive, readStudioSource, validateStudioMedia } from "../author/studio-files";
import { useStudioAnalysis } from "../author/use-studio-analysis";
import { errorCodeOf } from "../lib/auth-errors";
import { chartErrorMessage } from "../lib/chart-errors";
import { FilePickerButton } from "./local-draft-files";
import { publicDifficultyName } from "./public-chart-card";
import { StudioGrid } from "./studio-grid";
import { StudioPlayer } from "./studio-player";
import { StudioSource } from "./studio-source";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { ConfirmationDialog } from "./ui/confirmation-dialog";
import { Select } from "./ui/form-controls";
import { DownloadIcon, Music2Icon, PlayIcon, RefreshCwIcon, RotateCcwIcon, XIcon } from "./ui/icons";
import { Input } from "./ui/input";
import "./simai-studio.css";

type Props = {
  value: StudioDocument;
  onChange(value: StudioDocument): void;
  onApply(file: File, value: StudioDocument): void;
  onCancel(): void;
  onSave(): void;
  locked: boolean;
  dirty: boolean;
  error?: string;
  status: string | null;
};

function diagnostic(code: string) {
  switch (code) {
    case "UNKNOWN_TOKEN": return m.studio_unknown();
    case "MISSING_START_BPM": return m.studio_bpm_missing();
    case "NOTE_OUT_OF_RANGE": return m.studio_lane_invalid();
    case "CHART_DIFFICULTY_INVALID": return m.studio_slot_invalid();
    case "CHART_METADATA_INVALID": return m.studio_timing_invalid();
    case "CHART_COMPLEXITY_EXCEEDED": return m.studio_limit();
    case "CHART_ASSET_TOO_LARGE": return m.chart_error_expanded();
    case "WARNINGS_TRUNCATED": return m.chart_warning_truncated();
    case "EMPTY_DIFFICULTY": return m.studio_empty();
    default: return m.studio_unsupported();
  }
}

function download(file: File) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

// Cap the undo stack by both count and source size. Media blobs stay outside the stack.
function push(stack: Edit[], edit: Edit) {
  stack.push(edit);
  let size = stack.reduce((total, item) => total + item.source.length, 0);
  while (stack.length > 100 || size > 4_194_304 && stack.length > 1) size -= stack.shift()!.source.length;
}

export default function SimaiStudio({ value, onChange, onApply, onSave, onCancel, status, locked, dirty, error }: Props) {
  const { source, media } = value;
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const history = useRef({ undo: [] as Edit[], redo: [] as Edit[], typedAt: 0 });
  const restore = useRef<number | null>(null);
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<File | "cancel" | null>(null);
  const [problem, setProblem] = useState<string>();
  const [grid, setGrid] = useState(false);
  const preview = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState(() => Math.max(0, source.indexOf(",")));
  const [priorOffset, setPriorOffset] = useState(offset);
  const [slot, setSlot] = useState<ChartDifficulty>();
  const [seek, setSeek] = useState<{ ms: number; play?: boolean }>();
  const { pending, analysis, analyzedSource } = useStudioAnalysis(source, grid);
  const tracks = analysis?.difficulties ?? [];
  const track = (analysis && !pending ? trackAtOffset(analysis, offset) : undefined) ??
    tracks.find(row => row.difficulty === slot) ?? tracks.find(row => row.chart) ?? tracks[0];
  const cell = track && (cellAtOffset(track, pending ? priorOffset : offset) ?? track.cells[0]);
  const issues = analysis?.diagnostics ?? [];
  const disabled = locked || busy;
  const canApply = analysis && !pending && !issues.length && tracks.some(row => row.noteCount > 0);
  const showGrid = grid && track && track.cells.length > 0;
  const currentSlot = track?.difficulty ?? 5;
  const remaining = slots.filter(number => !tracks.some(row => row.difficulty === number));

  useEffect(() => () => active.current?.abort(), []);
  useLayoutEffect(() => {
    const field = textarea.current;
    if (!field) return;
    if (restore.current === null) {
      // Opening a score or changing metadata moves the browser caret to EOF.
      // Synchronize it without stealing focus or cancelling a text selection.
      if (document.activeElement !== field && field.selectionStart !== offset) field.setSelectionRange(offset, offset);
      return;
    }
    const next = restore.current;
    restore.current = null;
    field.focus({ preventScroll: true });
    field.setSelectionRange(next, next);
    const top = (source.slice(0, next).split("\n").length - 1) * parseFloat(getComputedStyle(field).lineHeight);
    if (top < field.scrollTop || top + 36 > field.scrollTop + field.clientHeight) field.scrollTop = Math.max(0, top - field.clientHeight / 3);
    field.scrollIntoView?.({ block: "nearest" });
  });

  function cursor(next: number) {
    setOffset(next);
    if (analysis && !pending) setSlot(trackAtOffset(analysis, next)?.difficulty ?? track?.difficulty);
  }

  function locate(next: number) {
    restore.current = next;
    setGrid(false);
    cursor(next);
    // Re-select even if the playhead is already on the active cell.
    if (!showGrid && next === offset && textarea.current) {
      textarea.current.focus();
      textarea.current.setSelectionRange(next, next);
      restore.current = null;
    }
  }

  function change(next: Edit, typed = false, focus = !typed && !showGrid) {
    if (disabled || next.source === source) return;
    const stack = history.current;
    if (!typed || Date.now() - stack.typedAt > 550) push(stack.undo, { source, offset });
    stack.typedAt = typed ? Date.now() : 0;
    stack.redo = [];
    setSlot(track?.difficulty);
    if (!pending) setPriorOffset(offset);
    if (focus) restore.current = next.offset;
    setOffset(next.offset);
    onChange({ ...value, source: next.source });
  }

  function undo(redo: boolean) {
    const stack = history.current;
    const next = (redo ? stack.redo : stack.undo).pop();
    if (!next) return;
    push(redo ? stack.undo : stack.redo, { source, offset });
    stack.typedAt = 0;
    if (!pending) setPriorOffset(offset);
    if (!showGrid) restore.current = next.offset;
    setOffset(next.offset);
    onChange({ ...value, source: next.source });
  }

  function shortcut(event: KeyboardEvent) {
    if (disabled || event.nativeEvent.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "s") { event.preventDefault(); if (dirty) onSave(); }
    if (key === "enter") {
      event.preventDefault();
      if (!pending && cell && track?.chart) setSeek({ ms: cell.chartSeconds * 1000, play: true });
    }
    if ((key === "z" || key === "y") && !(event.target instanceof HTMLInputElement)) {
      event.preventDefault();
      undo(key === "y" || event.shiftKey);
    }
  }

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (active.current || locked) return;
    const operation = new AbortController();
    active.current = operation;
    setProblem(undefined);
    setBusy(true);
    try { await work(operation.signal); }
    catch (failure) {
      if (!operation.signal.aborted) {
        const code = errorCodeOf(failure);
        setProblem(code === "STUDIO_EXTRA_FILES" ? m.studio_extra_files()
          : code === "CHART_PACKAGE_INVALID" ? m.ui_author_archive_invalid() : chartErrorMessage(failure));
      }
    } finally {
      active.current = null;
      if (!operation.signal.aborted) setBusy(false);
    }
  }

  function open(file: File) {
    void run(async signal => {
      const next = /\.txt$/i.test(file.name)
        ? { source: await readStudioSource(file, signal), media } : await readStudioArchive(file, signal);
      if (signal.aborted) return;
      history.current = { undo: [], redo: [], typedAt: 0 };
      setGrid(false);
      setSlot(undefined);
      setSeek(undefined);
      setOffset(Math.max(next.source.indexOf(","), 0));
      onChange(next);
    });
  }

  function pack(apply: boolean) {
    void run(async signal => {
      const file = await packStudioArchive(source, media, signal);
      if (signal.aborted) return;
      if (apply) onApply(file, value);
      else download(file);
    });
  }

  function field(label: string, key: Parameters<typeof setField>[2]) {
    return <label>{label}<Input value={fieldValue(source, key)} maxLength={120}
      onChange={event => change(setField(source, offset, key, event.target.value), true, false)} /></label>;
  }

  return <section className="community-draft-panel simai-studio" aria-labelledby={id} onKeyDown={shortcut}>
    <div className="simai-bar simai-title">
      <h2 className="community-section-title" id={id}>
        <Music2Icon aria-hidden="true" />
        <span>{fieldValue(source, "title").trim() || m.studio_untitled()}</span>
      </h2>
      <span className="simai-hint" role="status">{busy ? m.ui_author_draft_checking() : status}</span>
      <div className="simai-row simai-commands">
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => setConfirm("cancel")}>{m.studio_close()}</Button>
        <Button type="button" variant="outline" disabled={disabled || !dirty} onClick={onSave}>{m.local_chart_draft_save()}</Button>
        <Button type="button" aria-describedby={`${id}-hint`} disabled={disabled || !canApply} onClick={() => pack(true)}>{m.studio_apply()}</Button>
      </div>
    </div>
    {error || problem ? <Alert role="alert" variant="destructive">{error || problem}</Alert> : null}
    <fieldset disabled={disabled} className="simai-project">
      <div className="simai-row simai-files">
        <FilePickerButton id={`${id}-open`} label={m.studio_import()} accept=".txt,.adx,.zip"
          onFiles={([file]) => { if (file) setConfirm(file); }} />
        <FilePickerButton id={`${id}-audio`} label={m.chart_audio()} accept={CHART_AUDIO_ACCEPT}
          onFiles={([file]) => { if (file) attach("audio", file); }} />
        {asset("audio")}
        <Button type="button" variant="ghost" disabled={!source} onClick={() =>
          download(new File([source], "maidata.txt", { type: "text/plain;charset=utf-8" }))}><DownloadIcon />TXT</Button>
        <Button type="button" variant="ghost" disabled={!source.trim()} onClick={() => pack(false)}><DownloadIcon />ZIP</Button>
      </div>
      <details>
        <summary>{m.studio_properties()}</summary>
        <p id={`${id}-hint`} className="simai-hint">{m.studio_hint()}</p>
        <div className="simai-fields">
          {field(m.chart_title_label(), "title")}
          {field(m.chart_artist_label(), "artist")}
          {field(m.studio_first(), "first")}
          {field(m.studio_level({ name: publicDifficultyName(currentSlot) }), `lv_${currentSlot}`)}
          {field(m.chart_metadata_designer(), `des_${currentSlot}`)}
        </div>
        <div className="simai-row">
          <FilePickerButton id={`${id}-cover`} label={m.chart_cover()} accept=".jpg,.jpeg,.png,.webp"
            onFiles={([file]) => { if (file) attach("cover", file); }} />
          {asset("cover")}
          <FilePickerButton id={`${id}-video`} label="PV" accept=".mp4,.webm"
            onFiles={([file]) => { if (file) attach("video", file); }} />
          {asset("video")}
        </div>
        <p className="simai-hint">{m.chart_parts_hint()}</p>
      </details>
    </fieldset>

    <div className="simai-workspace">
      <div className="simai-editor">
        <div className="simai-bar simai-difficulty">
          <div className="simai-row">
            {tracks.length > 0 && <Select aria-label={m.studio_difficulty()} disabled={disabled || pending}
              value={currentSlot} onChange={event => {
                const row = tracks.find(entry => entry.difficulty === Number(event.target.value))!;
                const next = row.cells[0]?.start ?? row.start;
                setSlot(row.difficulty);
                setSeek({ ms: 0 });
                if (showGrid && row.cells.length) setOffset(next);
                else locate(next);
              }}>
              {tracks.map(row => <option key={row.difficulty} value={row.difficulty}>
                {publicDifficultyName(row.difficulty)} {row.level}
              </option>)}
            </Select>}
            {!analysis?.legacy && remaining.length > 0 && <Select aria-label={m.studio_add()} disabled={disabled || pending}
              value="" onChange={event => {
                const next = addDifficulty(source, Number(event.target.value) as ChartDifficulty, track?.chart?.bpm ?? 120);
                if (next) change(next);
              }}>
              <option disabled value="">{m.studio_add()}</option>
              {remaining.map(number => <option key={number} value={number}>{publicDifficultyName(number)}</option>)}
            </Select>}
          </div>
          <div className="simai-row">
            <Button type="button" variant="ghost" size="icon" aria-label={m.studio_undo()} title={m.studio_undo()}
              disabled={disabled || !history.current.undo.length} onClick={() => undo(false)}><RotateCcwIcon /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label={m.studio_redo()} title={m.studio_redo()}
              disabled={disabled || !history.current.redo.length} onClick={() => undo(true)}><RefreshCwIcon /></Button>
          </div>
        </div>
        <div className="simai-bar">
          <div className="simai-modes">
            <button type="button" aria-pressed={!showGrid} onClick={() => locate(offset)}>{m.studio_text()}</button>
            <button type="button" aria-pressed={!!showGrid} disabled={pending || !track?.cells.length}
              onClick={() => setGrid(true)}>{m.studio_grid()}</button>
          </div>
          <Button type="button" variant="outline" disabled={pending || !track?.chart || !cell}
            onClick={() => {
              if (!cell) return;
              setSeek({ ms: cell.chartSeconds * 1000, play: true });
              const stage = preview.current;
              if (stage && stage.getBoundingClientRect().top > window.innerHeight * 0.6) {
                stage.scrollIntoView?.({ block: "center" });
              }
            }}>
            <PlayIcon />{m.studio_play_here()}
          </Button>
        </div>
        {showGrid && track ? <StudioGrid source={analyzedSource ?? source} track={track} cell={cell} disabled={disabled || pending}
          edit={change} locate={(point, show) => {
            if (show) locate(point.start);
            else { cursor(point.start); setSeek({ ms: point.chartSeconds * 1000 }); }
          }} /> : <StudioSource source={source} textarea={textarea} edit={change} onCursor={cursor} disabled={disabled} />}
        <div className="simai-bar simai-hint">
          <span>{pending ? m.studio_checking() : track?.chart ? m.chart_notes({ count: String(track.noteCount) }) : null}</span>
          {!pending && cell && <span>{cell.bpm} BPM · 1/{cell.divisor} · {cell.seconds.toFixed(3)} s</span>}
        </div>
        {!pending && !analysis ? <Alert role="alert">{m.author_analysis_failed()}</Alert> : null}
        {!pending && analysis && !canApply && !issues.length ? <p className="simai-hint">{m.studio_empty()}</p> : null}
        {!pending && issues.length > 0 ? <ul className="simai-issues" aria-label={m.chart_warnings()}>
          {issues.map((issue, index) => <li key={index}>
            <button type="button" disabled={issue.offset === undefined} onClick={() => locate(issue.offset!)}>
              {issue.difficulty ? publicDifficultyName(issue.difficulty) : null} {issue.line ? `${issue.line}:${issue.column} · ` : null}
              {diagnostic(issue.code)}
            </button>
          </li>)}
        </ul> : null}
        {analysis?.legacy ? <p className="simai-hint">{m.chart_warning_legacy()}</p> : null}
      </div>
      <StudioPlayer ref={preview} chart={track?.chart ?? null} durationMs={track?.durationMs ?? 0} audio={media.audio}
        seek={seek} onLocate={ms => {
          if (track && !pending) locate(cellAtChartTime(track, ms / 1000)?.start ?? track.start);
        }} />
    </div>
    <p className="simai-hint simai-shortcuts">{m.studio_shortcuts()}</p>

    <ConfirmationDialog open={!!confirm} onOpenChange={next => { if (!next) setConfirm(null); }}
      title={confirm === "cancel" ? m.studio_close() : m.studio_import()}
      description={confirm === "cancel" ? m.studio_close_hint() : m.studio_import_hint({ name: confirm?.name ?? "" })}
      cancelLabel={m.dash_cancel()} confirmLabel={confirm === "cancel" ? m.studio_close() : m.studio_replace()}
      onConfirm={() => {
        setConfirm(null);
        if (confirm === "cancel") onCancel();
        else if (confirm) open(confirm);
      }} />
  </section>;

  function attach(role: keyof StudioDocument["media"], file: File | null) {
    if (disabled) return;
    try {
      if (file) validateStudioMedia(role, file);
      setProblem(undefined);
      onChange({ ...value, media: { ...media, [role]: file } });
    } catch (failure) { setProblem(chartErrorMessage(failure)); }
  }

  function asset(role: keyof StudioDocument["media"]) {
    const file = media[role];
    return file && <span className="simai-asset">
      <span>{file.name}</span>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`${m.chart_part_remove()} ${file.name}`}
        onClick={() => attach(role, null)}><XIcon /></Button>
    </span>;
  }
}

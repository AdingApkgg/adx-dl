import { type CSSProperties, type KeyboardEvent, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { localizeHref } from "@/paraglide/runtime.js";
import { m } from "@/paraglide/messages.js";
import { CHART_AUDIO_ACCEPT } from "@/shared/chart-audio";
import type { ChartDifficulty } from "@/shared/charts";
import { cellAtChartTime, cellAtOffset, trackAtOffset } from "../author/studio-analysis";
import { addDifficulty, blankStudio, type Edit, editBody, fieldValue, openingClock, openingPosition, placeNote, scoreBody, setField, setOpeningClock, setTrackTempo, slots, type StudioDocument } from "../author/studio-document";
import { timingExample } from "../author/studio-example";
import { nearestCell } from "../author/studio-timing";
import { packStudioArchive, readStudioArchive, readStudioSource, validateStudioMedia } from "../author/studio-files";
import { useStudioAnalysis } from "../author/use-studio-analysis";
import { errorCodeOf } from "../lib/auth-errors";
import { chartErrorMessage } from "../lib/chart-errors";
import { FilePickerButton } from "./local-draft-files";
import { publicDifficultyName } from "./public-chart-card";
import { StudioGrid } from "./studio-grid";
import { StudioDivider, StudioPresets, usePreviewSplit, useStudioLayout } from "./studio-layout";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";
import { type StudioCommands, StudioPlayer } from "./studio-player";
import { revealCaret, StudioSource } from "./studio-source";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { ConfirmationDialog } from "./ui/confirmation-dialog";
import { Select } from "./ui/form-controls";
import { ArrowLeftIcon, ChevronDownIcon, DownloadIcon, EyeIcon, FolderInputIcon, KeyboardIcon, MaximizeIcon, MinimizeIcon, PlayIcon, PlusIcon, RefreshCwIcon, RotateCcwIcon, XIcon } from "./ui/icons";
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
  const layout = useStudioLayout();
  const [project, setProject] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(true);
  const inline = layout.compact && !layout.watch && previewOpen;
  const followEdit = useRef(false);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [following, setFollowing] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [raw, setRaw] = useState(false);
  const commands = useRef<StudioCommands>(null);
  const moving = useRef(false);
  const [mode, setMode] = useState<"source" | "grid" | "pad">("source");
  const grid = mode === "grid" || mode === "pad";
  const [projection, setProjection] = useState<ReturnType<typeof placeNote>>(null);
  const [initial] = useState(() => openingPosition(source));
  const [offset, setOffset] = useState(initial.offset);
  const [priorOffset, setPriorOffset] = useState(offset);
  const [slot, setSlot] = useState<ChartDifficulty | undefined>(initial.slot);
  const [seek, setSeek] = useState<{ ms: number; play?: boolean; follow?: boolean }>();
  const [documentId, setDocumentId] = useState(0);
  const { pending, analysis, analyzedSource } = useStudioAnalysis(source, grid, documentId);
  const tracks = analysis?.difficulties ?? [];
  const projected = pending && projection?.next.source === source ? projection.track : undefined;
  const track = projected ?? (analysis && !pending ? trackAtOffset(analysis, offset) : undefined) ??
    tracks.find(row => row.difficulty === slot) ?? tracks.find(row => row.chart) ?? tracks[0];
  const cell = track && (cellAtOffset(track, pending && !projected ? priorOffset : offset) ?? track.cells[0]);
  const issues = analysis?.diagnostics ?? [];
  const disabled = locked || busy;
  const canApply = analysis && !pending && !issues.length && tracks.some(row => row.noteCount > 0);
  const showGrid = grid && track && track.cells.length > 0;
  const surface = showGrid && mode ? mode : "source";
  const preview = usePreviewSplit(layout, surface);
  const clock = track && !pending ? openingClock(source, track.start) : null;
  const currentSlot = track?.difficulty ?? slot ?? 5;
  const section = useMemo(() => scoreBody(source, currentSlot), [source, currentSlot]);
  const body = !raw && section && offset >= section.start && offset <= section.end ? section : null;
  const base = body?.start ?? 0;
  const localOffset = offset - base;
  const emptyScore = source === blankStudio().source;
  const canExample = emptyScore && !media.audio && !media.cover && !media.video;
  const parsedFirst = Number(fieldValue(source, "first"));
  const first = Number.isFinite(parsedFirst) ? parsedFirst : 0;
  const remaining = slots.filter(number => !tracks.some(row => row.difficulty === number));

  // A text edit can change the timing map. Follow the caret only once the
  // worker has parsed this exact document, without interrupting playback.
  useEffect(() => {
    if (!followEdit.current || pending) return;
    followEdit.current = false;
    if (cell && !media.audio) setSeek({ ms: cell.chartSeconds * 1000, follow: true });
  }, [pending, cell, source, media.audio]);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => { if (!pending) setProjection(null); }, [pending]);
  useEffect(() => {
    if ((!layout.focus && !layout.watch) || project || confirm) return;
    const exit = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || document.querySelector('[role="dialog"]')) return;
      if (layout.watch) layout.setWatch(false);
      else layout.setFocus(false);
    };
    document.addEventListener("keydown", exit);
    return () => document.removeEventListener("keydown", exit);
  }, [layout.watch, layout.focus, layout.setWatch, layout.setFocus, project, confirm]);
  useLayoutEffect(() => {
    const field = textarea.current;
    if (!field) return;
    if (restore.current === null) {
      // Following must not focus the field or open a software keyboard.
      if (moving.current || (document.activeElement !== field && field.selectionStart !== localOffset)) {
        field.setSelectionRange(localOffset, localOffset);
        revealCaret(field);
      }
      moving.current = false;
      return;
    }
    const next = Math.max(0, restore.current - base);
    restore.current = null;
    moving.current = false;
    field.focus({ preventScroll: true });
    field.setSelectionRange(next, next);
    revealCaret(field);
  });

  function cursor(next: number) {
    if (!media.audio && next !== offset && track && !pending) {
      const point = cellAtOffset(track, next);
      if (point && point !== cell) setSeek({ ms: point.chartSeconds * 1000, follow: true });
    }
    setOffset(next);
    if (analysis && !pending) setSlot(trackAtOffset(analysis, next)?.difficulty ?? track?.difficulty);
  }

  function moveToTime(time: number, nearest: boolean) {
    if (disabled || pending || !track || project || confirm) return;
    const point = nearest ? nearestCell(track, time) : cellAtChartTime(track, time);
    if (!point) return;
    const prefix = /^(?:\s|\([\d.]+\)|\{[\d.]+\})*/.exec(source.slice(point.start, point.end))![0];
    const next = point.start + prefix.length;
    if (next === offset) return;
    moving.current = !showGrid;
    setOffset(next);
  }

  function seekCursor(local: number) {
    if (!analysis || pending) return;
    const next = local + base;
    const target = trackAtOffset(analysis, next);
    const point = target && cellAtOffset(target, next);
    if (point) setSeek({ ms: point.chartSeconds * 1000 });
  }

  function freeCursor() {
    if (playing && following) setFollowing(false);
  }

  function locate(next: number) {
    restore.current = next;
    layout.setWatch(false);
    setMode("source");
    cursor(next);
    // Re-select even if the playhead is already on the active cell.
    if (!layout.watch && !showGrid && next === offset && textarea.current) {
      textarea.current.focus({ preventScroll: true });
      textarea.current.setSelectionRange(next - base, next - base);
      restore.current = null;
    }
  }

  function change(next: Edit, typed = false, focus = !typed && !showGrid) {
    if (disabled || next.source === source) return;
    if (typed && !project) freeCursor();
    const stack = history.current;
    if (!typed || Date.now() - stack.typedAt > 550) push(stack.undo, { source, offset });
    stack.typedAt = typed ? Date.now() : 0;
    stack.redo = [];
    setSlot(track?.difficulty);
    if (!pending) setPriorOffset(offset);
    if (focus) restore.current = next.offset;
    followEdit.current = !showGrid && !project;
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
    followEdit.current = true;
    setOffset(next.offset);
    onChange({ ...value, source: next.source });
  }

  function audition() {
    if (pending || !cell || !track?.chart) return;
    if (layout.compact) setPreviewOpen(true);
    setSeek({ ms: cell.chartSeconds * 1000, play: true });
  }

  function shortcut(event: KeyboardEvent) {
    if (disabled || event.nativeEvent.isComposing || event.altKey || project || confirm) return;
    const key = event.key.toLowerCase();
    const control = event.ctrlKey || event.metaKey;
    if (event.target === textarea.current && event.shiftKey &&
      ((!control && key === " ") || (control && ["x", "c", "enter"].includes(key)))) {
      event.preventDefault();
      if (event.repeat) return;
      if (key === "enter") commands.current?.stop();
      else if (key === "c") commands.current?.playStop();
      else commands.current?.toggle();
      return;
    }
    if (!control) return;
    if (key === "s") { event.preventDefault(); if (dirty) onSave(); }
    if (key === "enter") {
      event.preventDefault();
      audition();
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
      layout.setWatch(false);
      setMode("source");
      setRaw(false);
      setDocumentId(id => id + 1);
      const opening = openingPosition(next.source);
      setSlot(opening.slot);
      followEdit.current = true;
      setSeek(undefined);
      setOffset(opening.offset);
      onChange(next);
    });
  }

  function example() {
    if (!canExample || disabled) return;
    const sample = timingExample(m.studio_demo_title());
    history.current = { undo: [], redo: [], typedAt: 0 };
    setDocumentId(id => id + 1);
    setFollowing(true);
    setMode("source");
    setRaw(false);
    setSlot(5);
    setSeek(undefined);
    setOffset(openingPosition(sample.source).offset);
    setPreviewOpen(true);
    onChange(sample);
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

  const title = fieldValue(source, "title").trim() || m.studio_untitled();
  const focusLabel = layout.focus ? m.studio_exit_focus() : m.studio_focus();
  const apply = <Button type="button" variant="outline" title={m.studio_hint()} disabled={disabled || !canApply}
    onClick={() => { setProject(false); pack(true); }}>{m.studio_apply()}</Button>;
  const style = {
    "--studio-chrome": !layout.focus && !layout.keyboardHeight && layout.chromeHeight !== undefined
      ? `${layout.chromeHeight}px` : undefined,
    "--editor-share": layout.ratio / 100,
    "--live-size": inline ? `${preview.size}px` : undefined,
    "--preview-grip": inline ? `${preview.grip}px` : undefined,
    "--studio-viewport": layout.keyboardHeight ? `${layout.keyboardHeight}px` : undefined,
    "--studio-top": layout.keyboardHeight ? `${layout.keyboardTop}px` : undefined,
  } as CSSProperties;
  return <section className="community-draft-panel simai-studio" aria-labelledby={id} onKeyDown={shortcut}
    style={style} data-focus={layout.focus} data-keyboard={!!layout.keyboardHeight} data-compact={layout.compact}>
    <header className="simai-title">
      <Link to={localizeHref("/me/workbench")} aria-label={m.author_workbench()} title={m.author_workbench()}
        className="community-inline-action simai-back"><ArrowLeftIcon aria-hidden="true" /></Link>
      <div className="simai-name">
        <div><h1 id={id}>{m.studio_open()}</h1><strong title={title}>{title}</strong></div>
        <span role="status" data-dirty={dirty}>{busy ? m.ui_author_draft_checking() : status}</span>
      </div>
      {!layout.compact && <StudioPresets layout={layout} />}
      <Sheet open={project} onOpenChange={setProject}>
        <SheetTrigger asChild>
          <Button type="button" variant="outline" className="simai-open" aria-label={m.studio_project()} title={m.studio_project()}>
            <FolderInputIcon aria-hidden="true" /><span>{m.studio_files()}</span>
          </Button>
        </SheetTrigger>
        <SheetContent closeLabel={m.studio_close_panel()} side={layout.compact ? "bottom" : "right"} className="simai-sheet">
          <SheetHeader>
            <SheetTitle>{m.studio_project()}</SheetTitle>
            <SheetDescription>{m.studio_hint()}</SheetDescription>
          </SheetHeader>
          {problem && <Alert role="alert" variant="destructive">{problem}</Alert>}
          <fieldset disabled={disabled} className="simai-project">
            <div className="simai-row simai-files">
              <FilePickerButton id={`${id}-open`} label={m.studio_import()} accept=".txt,.adx,.zip"
                onFiles={([file]) => { if (file) { setProject(false); setConfirm(file); } }} />
              <FilePickerButton id={`${id}-audio`} label={m.chart_audio()} accept={CHART_AUDIO_ACCEPT}
                onFiles={([file]) => { if (file) attach("audio", file); }} />
              {asset("audio")}
              <Button type="button" variant="ghost" disabled={!source} onClick={() =>
                download(new File([source], "maidata.txt", { type: "text/plain;charset=utf-8" }))}><DownloadIcon />TXT</Button>
              <Button type="button" variant="ghost" disabled={!source.trim()} onClick={() => pack(false)}><DownloadIcon />ZIP</Button>
            </div>
            {clock && <form className="simai-clock simai-row" key={`${track.difficulty}-${clock.bpm}-${clock.divisor}`}
              onSubmit={event => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                const next = setOpeningClock(source, clock, String(fields.get("bpm")), String(fields.get("divisor")));
                if (!disabled && next) { change(next, false, false); setProject(false); }
              }}>
              <label>{m.studio_bpm()}<Input name="bpm" type="number" required min="0.001" step="any" defaultValue={clock.bpm} /></label>
              <label>{m.studio_division()}<Input name="divisor" type="number" required min="1" step="1" defaultValue={clock.divisor} /></label>
              <Button type="submit" variant="outline" disabled={disabled}>{m.studio_clock_apply()}</Button>
            </form>}
            <details>
              <summary>{m.studio_properties()}</summary>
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
            <details>
              <summary>{m.studio_help()}</summary>
              <p className="simai-hint">{m.studio_grid_hint()} {m.studio_locked()}</p>
              <p className="simai-hint">{m.studio_pad_hint()}</p>
              <p className="simai-hint">{m.studio_shortcuts()}</p>
              <p className="simai-hint">{m.studio_writing_hint()}</p>
              <p className="simai-hint">{m.studio_wave_hint()}</p>
            </details>
            <div className="simai-row simai-project-actions">
              <Button type="button" variant="outline" onClick={() => { setProject(false); setConfirm("cancel"); }}>{m.studio_close()}</Button>
              {layout.compact && apply}
            </div>
          </fieldset>
        </SheetContent>
      </Sheet>
      <Button type="button" aria-label={m.local_chart_draft_save()} title={m.local_chart_draft_save()}
        disabled={disabled || !dirty} onClick={onSave}>{m.site_save()}</Button>
      {!layout.compact && apply}
      <Button type="button" size="icon-touch" variant="ghost" title={focusLabel} aria-label={focusLabel}
        aria-pressed={layout.focus} onClick={() => layout.setFocus(!layout.focus)}>
        {layout.focus ? <MinimizeIcon /> : <MaximizeIcon />}
      </Button>
    </header>
    <div className="simai-workspace" data-watch={layout.watch} data-inline={inline}
      data-surface={surface} data-tight={inline && preview.tight} data-transport={inline ? preview.transport : undefined}
      data-pad-layout={inline && surface === "pad" ? preview.pad : undefined} ref={layout.workspace}>
      <div className="simai-editor" id={`${id}-editor`} hidden={layout.watch}>
        <div className="simai-difficulty">
          <div className="simai-modes">
            <button type="button" aria-pressed={!showGrid} onClick={() => locate(offset)}>{m.studio_text()}</button>
            <button type="button" aria-label={m.studio_grid()} aria-pressed={!!showGrid && mode === "grid"}
              disabled={(!projected && pending) || !track?.cells.length} onClick={() => setMode("grid")}>{m.studio_grid_short()}</button>
            <button type="button" aria-pressed={!!showGrid && mode === "pad"}
              disabled={(!projected && pending) || !track?.cells.length} onClick={() => setMode("pad")}>{m.studio_pad()}</button>
          </div>
          {tracks.length > 0 && <Select aria-label={m.studio_difficulty()} disabled={disabled || pending}
            value={currentSlot} onChange={event => {
              const row = tracks.find(entry => entry.difficulty === Number(event.target.value))!;
              const next = row.cells[0]?.start ?? row.start;
              setSlot(row.difficulty);
              setSeek(media.audio ? undefined : { ms: 0 });
              if (showGrid && row.cells.length) setOffset(next);
              else locate(next);
            }}>
            {tracks.map(row => <option key={row.difficulty} value={row.difficulty}>
              {publicDifficultyName(row.difficulty)} {row.level}
            </option>)}
          </Select>}
          {!analysis?.legacy && remaining.length > 0 && <div className="simai-add"><PlusIcon aria-hidden="true" /><Select title={m.studio_add()} aria-label={m.studio_add()} disabled={disabled || pending}
            value="" onChange={event => {
              const next = addDifficulty(source, Number(event.target.value) as ChartDifficulty, track?.chart?.bpm ?? 120);
              if (next) change(next);
            }}>
            <option disabled value="">{m.studio_add()}</option>
            {remaining.map(number => <option key={number} value={number}>{publicDifficultyName(number)}</option>)}
          </Select></div>}
        </div>
        {showGrid && track ? <StudioGrid source={projected ? source : analyzedSource ?? source} track={track} cell={cell}
          pad={mode === "pad"} disabled={disabled || (pending && !projected)}
          edit={change} place={(index, lane, tool, advance) => {
            if (disabled || (pending && !projected)) return;
            const update = placeNote(source, track, index, lane, tool, advance);
            if (!update) return;
            setProjection(update);
            freeCursor();
            setSeek({ ms: track.cells[index].chartSeconds * 1000, follow: true });
            change(update.next);
          }} locate={(point, show) => {
            freeCursor();
            if (show) locate(point.start);
            else { cursor(point.start); setSeek({ ms: point.chartSeconds * 1000, follow: true }); }
          }} /> : <StudioSource source={body ? source.slice(body.start, body.end) : source}
            empty={!!body && emptyScore} importSource={file => emptyScore ? open(file) : setConfirm(file)}
            offset={localOffset} textarea={textarea} disabled={disabled} following={following && playing}
            raw={!body} toggleRaw={section ? () => {
              setRaw(!!body);
              if (!body && (offset < section.start || offset > section.end)) setOffset(section.start);
              moving.current = true;
            } : undefined}
            edit={(edit, typed) => {
              if (body && /^\s*&[^=\n]+=/m.test(edit.source)) setRaw(true);
              change(body ? editBody(source, body, edit) : edit, typed);
            }}
            onCursor={local => cursor(local + base)} onSeek={seekCursor} onInteract={freeCursor} />}
        <div className="simai-feedback">
          {!project && (error || problem) ? <Alert role="alert" variant="destructive">{error || problem}</Alert> : null}
          {!pending && !analysis ? <Alert role="alert">{m.author_analysis_failed()}</Alert> : null}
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
        <div className="simai-dock">
          <Button type="button" variant="ghost" size="icon-touch" aria-label={m.studio_undo()} title={m.studio_undo()}
            disabled={disabled || !history.current.undo.length} onClick={() => undo(false)}><RotateCcwIcon /></Button>
          <Button type="button" variant="ghost" size="icon-touch" className="simai-redo" aria-label={m.studio_redo()} title={m.studio_redo()}
            disabled={disabled || !history.current.redo.length} onClick={() => undo(true)}><RefreshCwIcon /></Button>
          <button type="button" className="simai-tempo" onClick={() => setProject(true)} aria-label={m.studio_clock()} title={m.studio_clock()}>
            <span>{cell ? `${cell.bpm} BPM · 1/${cell.divisor}` : m.studio_clock()}</span>
            <span>{cell && `${cell.seconds.toFixed(3)} s`}{track?.chart && <small> · {m.chart_notes({ count: String(track.noteCount) })}</small>}</span>
          </button>
          {layout.keyboardHeight > 0 && inline ? <Button type="button" variant="outline" size="icon-touch"
            className="simai-dismiss" title={m.studio_hide_keyboard()} aria-label={m.studio_hide_keyboard()}
            onClick={() => textarea.current?.blur()}>
            <KeyboardIcon /><ChevronDownIcon />
          </Button> : layout.compact && <Button type="button" variant="outline" className="simai-watch" aria-label={m.studio_watch()}
            title={previewOpen ? m.studio_hide_preview() : m.studio_show_preview()}
            aria-pressed={previewOpen} onClick={() => setPreviewOpen(open => !open)}>
            <EyeIcon /><span>{m.studio_watch()}</span>
          </Button>}
          <Button type="button" className="simai-play" aria-label={m.studio_play_here()} title={m.studio_play_here()}
            disabled={pending || !track?.chart || !cell} onClick={audition}>
            <PlayIcon /><span>{layout.compact && (!inline || !layout.keyboardHeight || (layout.landscape && layout.keyboardHeight < 160))
              ? m.studio_short_play() : m.studio_play_here()}</span>
          </Button>
        </div>
      </div>
      {!layout.compact && <StudioDivider layout={layout} paneId={`${id}-editor`} />}
      {inline && preview.max > preview.min && <StudioDivider
        mode={layout.landscape ? "landscape" : "portrait"} layout={preview} paneId={`${id}-preview`} />}
      <StudioPlayer id={`${id}-preview`} hidden={layout.compact && !layout.watch && !previewOpen}
        onExpand={inline ? () => layout.setWatch(true) : undefined}
        onBack={layout.watch ? () => layout.setWatch(false) : undefined}
        chart={track?.chart ?? null} durationMs={track?.durationMs ?? 0} audio={media.audio}
        commands={commands}
        desk={{
          host, cursor: cell?.chartSeconds, first, following, setFollowing, playing: setPlaying, move: moveToTime,
          locked: disabled || !!analysis?.legacy, editable: !disabled && !pending && !!section,
          setFirst: seconds => change(setField(source, offset, "first", String(seconds)), false, false),
          setTempo: bpm => {
            const next = setTrackTempo(source, offset, currentSlot, bpm);
            if (next) change(next, false, false);
          },
          example: canExample ? example : undefined,
          attach: file => attach("audio", file),
        }}
        seek={seek} onLocate={ms => {
          if (track && !pending) locate(cellAtChartTime(track, ms / 1000)?.start ?? track.start);
        }} />
    </div>

    <div ref={setHost} className="simai-scorebar" />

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

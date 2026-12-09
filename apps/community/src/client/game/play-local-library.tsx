import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { publicDifficultyName } from "@/client/components/public-chart-card";
import { Button } from "@/client/components/ui/button";
import { m } from "@/paraglide/messages.js";
import type { ChartDifficulty } from "@/shared/charts";
import {
  inspectPlayLocalFiles, PLAY_LOCAL_ACCEPT, type PlayLocalDirectory, PlayLocalError, type PlayLocalSelection, readPlayLocalFolder,
} from "./play-local";
import {
  listSavedPlayLocalSongs, PLAY_LOCAL_SAVED_LIMITS, readSavedPlayLocalSong, removeSavedPlayLocalSong, type SavedPlayLocalSong, savePlayLocalSong,
} from "./play-local-storage";

export type { PlayLocalSelection } from "./play-local";

type Issue = PlayLocalError["code"] | "read_failed" | "saved_read_failed";
type Mode = "files" | "folder";
type State = { phase: "idle" | "loading" }
  | { phase: "error"; issue: Issue }
  | { phase: "ready"; chart: Awaited<ReturnType<typeof inspectPlayLocalFiles>>; id: number; savedId?: number };
type Ready = Extract<State, { phase: "ready" }>;
type Library = { phase: "loading" | "unavailable" } | { phase: "ready"; songs: SavedPlayLocalSong[] };

const messages = {
  missing_maidata: m.play_local_missing_maidata,
  missing_audio: m.play_local_missing_audio,
  ambiguous: m.play_local_ambiguous,
  invalid: m.play_local_invalid,
  limits: m.play_local_limits,
  no_difficulties: m.play_local_no_difficulties,
  folder_unavailable: m.play_local_folder_unavailable,
  read_failed: m.play_local_read_failed,
  saved_read_failed: m.play_local_saved_read_failed,
} satisfies Record<Issue, () => string>;

let nextId = 0;
function nativePicker() {
  const picker = (window as Window & {
    showDirectoryPicker?: (options: { mode: "read" }) => Promise<PlayLocalDirectory>;
  }).showDirectoryPicker;
  return typeof picker === "function" ? picker : undefined;
}

/** One active chart, with optional on-device saves. The parent owns playback and object URLs. */
export function PlayLocalLibrary({ onSelect }: { onSelect: (selection: PlayLocalSelection) => void }) {
  const id = useId();
  const active = useRef<AbortController | null>(null);
  const [nativeFolder, setNativeFolder] = useState(false);
  const [state, setState] = useState<State>({ phase: "idle" });
  const [library, setLibrary] = useState<Library>({ phase: "loading" });
  const [busy, setBusy] = useState(false);
  const [storageIssue, setStorageIssue] = useState<"full" | "failed">();
  const mutating = useRef(false);
  useEffect(() => {
    setNativeFolder(Boolean(nativePicker()));
    let disposed = false;
    void listSavedPlayLocalSongs().then(
      songs => { if (!disposed) setLibrary({ phase: "ready", songs }); },
      () => { if (!disposed) setLibrary({ phase: "unavailable" }); },
    );
    return () => { disposed = true; active.current?.abort(); };
  }, []);

  function begin() {
    active.current?.abort();
    active.current = new AbortController();
    setState({ phase: "loading" });
    return active.current.signal;
  }

  async function load(entries: Parameters<typeof inspectPlayLocalFiles>[0], mode: Mode, signal: AbortSignal, savedId?: number) {
    try {
      const chart = await inspectPlayLocalFiles(entries, mode, signal);
      if (!signal.aborted) setState({ phase: "ready", chart, id: ++nextId, savedId });
    } catch (error) {
      if (!signal.aborted) setState({ phase: "error", issue: error instanceof PlayLocalError ? error.code : "read_failed" });
    }
  }

  function chooseFiles(event: ChangeEvent<HTMLInputElement>, mode: Mode) {
    const input = event.currentTarget;
    // Inspect consumes the bounded FileList synchronously before its first file read.
    if (input.files?.length) void load(input.files, mode, begin());
    input.value = "";
  }

  async function chooseFolder() {
    const picker = nativePicker();
    if (!picker) { setNativeFolder(false); return; }
    const previous = state;
    const signal = begin();
    try {
      // Call directly in the user-gesture stack. No queryPermission/requestPermission calls.
      const directory = await picker.call(window, { mode: "read" });
      const entries = await readPlayLocalFolder(directory, signal);
      await load(entries, "folder", signal);
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof DOMException && error.name === "AbortError") { setState(previous); return; }
      if (error instanceof PlayLocalError) { setState({ phase: "error", issue: error.code }); return; }
      setNativeFolder(false);
      setState({ phase: "error", issue: "folder_unavailable" });
    }
  }

  async function openSong(song: SavedPlayLocalSong) {
    const signal = begin();
    try {
      const files = await readSavedPlayLocalSong(song.id);
      if (signal.aborted) return;
      if (!files || !(files.maidata instanceof File) || !(files.audio instanceof File)
        || (files.cover !== undefined && !(files.cover instanceof File))
        || (files.video !== undefined && !(files.video instanceof File))) throw new Error("Missing saved song files");
      await load([files.maidata, files.audio, ...(files.cover ? [files.cover] : []), ...(files.video ? [files.video] : [])], "files", signal, song.id);
    } catch {
      if (!signal.aborted) setState({ phase: "error", issue: "saved_read_failed" });
    }
  }

  async function changeLibrary(change: () => Promise<void>) {
    if (mutating.current) return;
    mutating.current = true;
    setBusy(true);
    setStorageIssue(undefined);
    try { await change(); }
    catch (error) { setStorageIssue(error instanceof DOMException && error.name === "QuotaExceededError" ? "full" : "failed"); }
    finally { mutating.current = false; setBusy(false); }
  }

  function saveSong(ready: Ready) {
    void changeLibrary(async () => {
      const song = await savePlayLocalSong(ready.chart.title, ready.chart.files);
      setLibrary(current => current.phase === "ready" ? { ...current, songs: [song, ...current.songs] } : current);
      setState(current => current.phase === "ready" && current.id === ready.id ? { ...current, savedId: song.id } : current);
    });
  }

  function removeSong(song: SavedPlayLocalSong) {
    void changeLibrary(async () => {
      await removeSavedPlayLocalSong(song.id);
      setLibrary(current => current.phase === "ready" ? { ...current, songs: current.songs.filter(item => item.id !== song.id) } : current);
      setState(current => current.phase === "ready" && current.savedId === song.id ? { phase: "idle" } : current);
    });
  }

  function play(ready: Ready, difficulty: ChartDifficulty) {
    const key = ready.savedId === undefined ? ready.id : `saved-${ready.savedId}`;
    onSelect({
      identity: {
        chartId: `local-chart-${key}`, versionId: `local-version-${key}`, difficulty,
        title: ready.chart.title || m.play_history_untitled(),
      },
      files: ready.chart.files,
    });
  }

  const folderId = `${id}-folder`;
  const filesId = `${id}-files`;
  const formatsId = `${id}-formats`;
  return <section className="grid min-w-0 gap-4" aria-labelledby={`${id}-title`}>
    <header className="grid gap-2">
      <h2 id={`${id}-title`} className="text-xl font-semibold">{m.play_local_title()}</h2>
      <p>{m.play_local_help()}</p>
      <p id={formatsId}>{m.play_local_formats()}</p>
    </header>
    <div className="flex flex-wrap items-end gap-4">
      {nativeFolder
        ? <Button type="button" variant="outline" onClick={() => void chooseFolder()} disabled={state.phase === "loading"}
            aria-describedby={formatsId}>{m.play_local_choose_folder()}</Button>
        : <div className="grid min-w-0 gap-1">
            <label htmlFor={folderId}>{m.play_local_choose_folder()}</label>
            <input id={folderId} type="file" multiple {...{ webkitdirectory: "" }} className="max-w-full"
              aria-describedby={formatsId} onChange={event => chooseFiles(event, "folder")} />
          </div>}
      <div className="grid min-w-0 gap-1">
        <label htmlFor={filesId}>{m.play_local_choose_files()}</label>
        <input id={filesId} type="file" multiple accept={PLAY_LOCAL_ACCEPT} className="max-w-full"
          aria-describedby={formatsId} onChange={event => chooseFiles(event, "files")} />
      </div>
    </div>
    {state.phase === "loading" && <p role="status">{m.play_local_reading()}</p>}
    {state.phase === "error" && <p role="alert">{messages[state.issue]()}</p>}
    {state.phase === "ready" && <div className="grid min-w-0 gap-2">
      <h3 className="break-words text-lg font-semibold" dir="auto">{state.chart.title || m.play_history_untitled()}</h3>
      {state.chart.skipped > 0 && <p>{m.play_local_skipped()}</p>}
      <div className="flex flex-wrap gap-2">
        {state.chart.difficulties.map(({ difficulty, level }) => {
          const label = [publicDifficultyName(difficulty), level].filter(Boolean).join(" · ");
          return <Button key={difficulty} type="button" onClick={() => play(state, difficulty)}>
            {m.play_local_play_difficulty({ difficulty: label })}
          </Button>;
        })}
      </div>
      {state.savedId !== undefined ? <p role="status">{m.play_local_saved()}</p>
        : library.phase === "ready" && <div><Button type="button" variant="outline" disabled={busy} onClick={() => saveSong(state)}>
            {m.play_local_save()}
          </Button></div>}
    </div>}
    <section className="grid min-w-0 gap-2" aria-labelledby={`${id}-saved`}>
      <h3 id={`${id}-saved`} className="text-lg font-semibold">{m.play_local_saved_title()}</h3>
      {library.phase === "unavailable" && <p>{m.play_local_saved_unavailable()}</p>}
      {storageIssue && <p role="alert">{storageIssue === "full" ? m.play_local_saved_full() : m.play_local_saved_failed()}</p>}
      {library.phase === "ready" && <>
        <p>{m.play_local_saved_help({ songs: PLAY_LOCAL_SAVED_LIMITS.songs, size: PLAY_LOCAL_SAVED_LIMITS.bytes / (1024 * 1024) })}</p>
        {library.songs.length === 0 ? <p>{m.play_local_saved_empty()}</p> : <ul className="grid gap-2">
          {library.songs.map(song => {
            const title = song.title || m.play_history_untitled();
            return <li key={song.id} className="flex min-w-0 flex-wrap items-center gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => void openSong(song)}
                aria-label={m.play_local_saved_open({ title })} className="min-w-0 max-w-full">
                <span className="truncate" dir="auto">{title}</span>
              </Button>
              <Button type="button" variant="ghost" disabled={busy || state.phase === "loading"} onClick={() => removeSong(song)}
                aria-label={m.play_local_saved_remove({ title })}>{m.play_local_saved_remove_button()}</Button>
            </li>;
          })}
        </ul>}
      </>}
    </section>
  </section>;
}

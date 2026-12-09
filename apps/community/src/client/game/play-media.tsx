import { useEffect, useRef, useState } from "react";
import { Button } from "@/client/components/ui/button";
import { m } from "@/paraglide/messages.js";
import {
  openPlayMirror,
  PLAY_RECORDING_LIMIT_MINUTES,
  PlayMediaError,
  type PlayRecordingAudio,
  type PlayRecordingState,
  recordingFilename,
  startPlayRecording,
  supportsPlayRecording,
} from "./play-media-runtime";
import styles from "./play-media.module.css";

export type { PlayRecordingAudio } from "./play-media-runtime";
export type PlayMediaOptions = {
  getCanvas(): HTMLCanvasElement | null;
  getRecordingAudio?(): PlayRecordingAudio;
  /** When false, close the field mirror and finalize recording, keeping any completed clip. */
  enabled?: boolean;
  /** Allow opening only before the run so browser focus changes cannot pause it. */
  canOpenMirror?: boolean;
};
type MirrorState = "closed" | "open" | "blocked" | "failed";
const idle = { status: "idle" } as const;

/** Place at the session boundary if a clip should survive the board being replaced by results. */
export function usePlayMedia({ getCanvas, getRecordingAudio, enabled = true, canOpenMirror = enabled }: PlayMediaOptions) {
  const capture = useRef<ReturnType<typeof startPlayRecording> | null>(null);
  const popup = useRef<ReturnType<typeof openPlayMirror> | null>(null);
  const download = useRef<{ url: string; timer: number } | null>(null);
  const canvasGetter = useRef(getCanvas);
  const [recording, setRecording] = useState<PlayRecordingState>(idle);
  const [mirror, setMirror] = useState<MirrorState>("closed");
  const [supported, setSupported] = useState<boolean | null>(null);
  const [downloadFailed, setDownloadFailed] = useState(false);

  useEffect(() => { canvasGetter.current = getCanvas; }, [getCanvas]);
  useEffect(() => {
    setSupported(supportsPlayRecording(window));
    function dispose() {
      capture.current?.dispose();
      capture.current = null;
      const child = popup.current;
      popup.current = null;
      child?.close();
      if (download.current) {
        window.clearTimeout(download.current.timer);
        URL.revokeObjectURL(download.current.url);
        download.current = null;
      }
    }
    function pagehide() {
      dispose();
      setRecording(idle);
      setMirror("closed");
      setDownloadFailed(false);
    }
    window.addEventListener("pagehide", pagehide);
    return () => {
      window.removeEventListener("pagehide", pagehide);
      dispose();
    };
  }, []);
  useEffect(() => {
    if (!enabled) {
      capture.current?.stop();
      popup.current?.close();
    }
  }, [enabled]);

  function startRecording() {
    if (!enabled || capture.current || recording.status === "ready") return;
    try {
      if (!supportsPlayRecording(window)) throw new PlayMediaError("unsupported");
      const canvas = getCanvas();
      if (!canvas) throw new PlayMediaError("failed");
      capture.current = startPlayRecording({
        host: window,
        canvas,
        audio: getRecordingAudio?.() ?? null,
        onState(state) {
          if (state.status !== "stopping") capture.current = null;
          setRecording(state);
        },
      });
      setDownloadFailed(false);
      setRecording({ status: "recording", audio: capture.current.audio });
    } catch (error) {
      setRecording({ status: "error", reason: error instanceof PlayMediaError && error.reason === "unsupported" ? "unsupported" : "failed" });
    }
  }

  function downloadRecording() {
    if (recording.status !== "ready") return;
    setDownloadFailed(false);
    let url: string | undefined;
    try {
      url = URL.createObjectURL(recording.blob);
      const link = document.createElement("a");
      link.download = recordingFilename(recording.blob);
      link.href = url;
      link.rel = "noopener";
      document.body.append(link);
      try { link.click(); } finally { link.remove(); }
      const currentUrl = url;
      // Give the browser time to resolve the URL after the click (including Safari).
      if (download.current) {
        window.clearTimeout(download.current.timer);
        URL.revokeObjectURL(download.current.url);
      }
      download.current = { url: currentUrl, timer: window.setTimeout(() => {
        URL.revokeObjectURL(currentUrl);
        download.current = null;
      }, 30_000) };
    } catch {
      if (url) URL.revokeObjectURL(url);
      setDownloadFailed(true);
    }
  }

  function openMirror() {
    if (!enabled || !canOpenMirror || popup.current) return;
    try {
      popup.current = openPlayMirror({ host: window,
        getCanvas: () => canvasGetter.current(), title: m.play_media_mirror_title(),
        onClose(reason) {
          if (!popup.current) return;
          popup.current = null;
          setMirror(reason === "failed" ? "failed" : "closed");
        },
      });
      setMirror("open");
    } catch (error) {
      setMirror(error instanceof PlayMediaError && error.reason === "popup" ? "blocked" : "failed");
    }
  }

  return {
    enabled, canOpenMirror: enabled && canOpenMirror, supported, recording, mirror, downloadFailed,
    startRecording, stopRecording: () => capture.current?.stop(), downloadRecording,
    discardRecording: () => { if (recording.status === "ready") { setRecording(idle); setDownloadFailed(false); } },
    openMirror, closeMirror: () => popup.current?.close(),
  };
}

export type PlayMedia = ReturnType<typeof usePlayMedia>;

function recordingMessage(recording: PlayRecordingState, supported: PlayMedia["supported"]): string {
  switch (recording.status) {
    case "idle": return supported === false ? m.play_media_unsupported() : "";
    case "recording": return recording.audio ? m.play_media_recording() : m.play_media_recording_silent();
    case "stopping": return m.play_media_stopping();
    case "ready": return [recording.audio ? m.play_media_ready() : m.play_media_ready_silent(), recording.limit && m.play_media_limit()].filter(Boolean).join(" ");
    case "error": return {
      unsupported: m.play_media_unsupported, failed: m.play_media_failed,
      size: m.play_media_size, empty: m.play_media_empty,
    }[recording.reason]();
  }
}

export function PlayMediaControls({ media }: { media: PlayMedia }) {
  const { enabled, recording, mirror } = media;
  if (!enabled && recording.status === "idle") return null;

  const recordingAction = recording.status === "ready" ? <>
    <Button type="button" size="sm" onClick={media.downloadRecording}>{m.play_media_download()}</Button>
    <Button type="button" size="sm" variant="outline" onClick={media.discardRecording}>{m.play_media_discard()}</Button>
  </> : recording.status === "recording" || recording.status === "stopping" ? (
    <Button type="button" size="sm" variant="outline" onClick={media.stopRecording} disabled={recording.status === "stopping"}>{m.play_media_stop()}</Button>
  ) : enabled ? (
    <Button type="button" size="sm" variant="outline" onClick={media.startRecording} disabled={media.supported !== true}>{m.play_media_record()}</Button>
  ) : null;

  return <fieldset className={styles.group}>
    <legend>{m.play_media_title()}</legend>
    {enabled && <p>{m.play_media_local()} {m.play_media_recording_cap({ minutes: PLAY_RECORDING_LIMIT_MINUTES })}</p>}
    {recordingAction && <div className={styles.actions}>{recordingAction}</div>}
    <div role="status">{recordingMessage(recording, media.supported)}</div>
    {media.downloadFailed && <p role="alert">{m.play_media_download_failed()}</p>}
    {enabled && <>
      <p>{m.play_media_mirror_hint()}</p>
      <div className={styles.actions}>
        {mirror === "open" ?
          <Button type="button" size="sm" variant="outline" onClick={media.closeMirror}>{m.play_media_mirror_close()}</Button> :
          <Button type="button" size="sm" variant="outline" onClick={media.openMirror} disabled={!media.canOpenMirror}>{m.play_media_mirror_open()}</Button>}
      </div>
      <div role="status">{mirror === "blocked" ? m.play_media_popup_blocked() : mirror === "failed" ? m.play_media_mirror_failed() : ""}</div>
    </>}
  </fieldset>;
}

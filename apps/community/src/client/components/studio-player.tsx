import type { Chart } from "@lxns-network/maimai-chart-engine";
import { useEffect, useEffectEvent, useMemo, type Ref, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";
import { PREVIEW_RATES, previewTime } from "../lib/chart-preview-controls";
import { createPreviewPlayer, type StudioPreviewPlayer } from "../lib/chart-preview-player";
import { buildDensity, initialPreviewRange, normalizePreviewRange, type PreviewRange } from "../lib/chart-preview-practice";
import { Button } from "./ui/button";
import { Select } from "./ui/form-controls";
import { ArrowLeftIcon, MaximizeIcon, PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon, Volume2Icon, VolumeXIcon, XIcon } from "./ui/icons";
import "./studio-player.css";

type StudioPlayerProps = {
  id?: string;
  ref?: Ref<HTMLElement>;
  hidden?: boolean;
  onBack?(): void;
  onExpand?(): void;
  chart: Chart | null;
  audio: File | null;
  /** All positions include the chart engine's four-beat lead-in. */
  durationMs: number;
  seek?: { ms: number; play?: boolean; follow?: boolean } | null;
  onLocate(ms: number): void;
};

function readout(seconds: number) {
  const ticks = Math.round(seconds * 100);
  return `${previewTime(ticks / 100)}.${String(ticks % 100).padStart(2, "0")}`;
}

export function StudioPlayer({ id, ref, hidden, onBack, onExpand, chart, audio, durationMs, seek, onLocate }: StudioPlayerProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef<StudioPreviewPlayer | null>(null);
  const applied = useRef<StudioPlayerProps["seek"]>(null);
  const [ready, setReady] = useState<StudioPreviewPlayer | null>(null);
  const [failed, setFailed] = useState(false);
  const [silent, setSilent] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [position, setPosition] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [range, setRange] = useState<PreviewRange | null>(null);
  const [loop, setLoop] = useState(false);
  // An unfinished chart may span just a few beats. Once the user starts playback,
  // expose the rest of the song too, without a second full-file decode.
  const leadIn = chart ? 240 / chart.bpm - (chart.firstMs ?? 0) / 1000 : 0;
  const audioEnd = audio && audioDuration > 0 ? Math.min(3600, audioDuration + leadIn) : 0;
  const duration = Number.isFinite(durationMs) && durationMs > 0 ? Math.max(durationMs / 1000, audioEnd) : 0;
  const playable = Boolean(chart && duration);
  const disabled = !playable || !ready;
  const density = useMemo(() => {
    const bins = buildDensity(chart?.notes ?? [], duration, 100);
    const peak = Math.max(1, ...bins.map(bin => bin.total));
    const path = bins.map((bin, i) => bin.total ? `M${i + 0.5} 32v-${2 + 28 * bin.total / peak}` : "").join("");
    return { path, width: Math.max(1, bins.length) };
  }, [chart, duration]);

  // A session owns the audio file. Edits replace only the chart and timing map.
  const openSession = useEffectEvent((element: HTMLCanvasElement) => {
    if (!chart) return null;
    const player = createPreviewPlayer({
      studio: chart, canvas: element, duration, localAssets: { audio: audio ?? undefined },
      rate, volume: muted ? 0 : 0.8, mirror: "none",
      onReady(value) {
        if (value) player.seek(position);
        setReady(value ? player : null);
      },
      onPosition: setPosition, onPlaying: setPlaying, onSilent: () => setSilent(true), onAudioDuration: setAudioDuration,
      onLoopDisabled: () => setLoop(false), onError: () => setFailed(true),
    });
    return player;
  });
  useEffect(() => {
    setReady(null); setPlaying(false); setFailed(false); setSilent(false);
    setRange(null); setLoop(false); setAudioDuration(0);
    if (!canvas.current || !playable) return;
    const player = openSession(canvas.current);
    current.current = player;
    return () => { player?.dispose(); current.current = null; };
  }, [audio, playable]);

  useEffect(() => {
    if (!chart || !playable) return;
    current.current?.replaceChart(chart, duration);
    setRange(previous => previous && previous.end > duration ? normalizePreviewRange(previous, duration) : previous);
  }, [chart, duration, playable]);

  useEffect(() => {
    if (!seek || applied.current === seek || !ready || current.current !== ready || !Number.isFinite(seek.ms)) return;
    applied.current = seek;
    if (seek.follow && (playing || loop)) return;
    ready.pause();
    ready.seek(seek.ms / 1000);
    if (seek.play && !hidden) void ready.play();
  }, [ready, seek, hidden, playing, loop]);
  useEffect(() => { if (hidden) current.current?.pause(); }, [hidden]);

  function chooseRange(value: PreviewRange | null, enabled = loop) {
    const next = value && normalizePreviewRange(value, duration);
    setRange(next); setLoop(Boolean(next && enabled));
    ready?.setRange(next, enabled);
  }

  function mark(point: "start" | "end") {
    const at = ready?.position() ?? position;
    const selection = range ?? initialPreviewRange(point === "end" ? Math.max(0, at - 8) : at, duration);
    if (selection) chooseRange({ ...selection, [point]: at });
  }

  const percent = (seconds: number) => `${duration ? Math.min(100, seconds / duration * 100) : 0}%`;
  const playbackLabel = playing ? m.chart_pause() : m.chart_play();
  const muteLabel = muted ? m.chart_preview_unmute() : m.chart_preview_mute();
  function togglePlayback() {
    if (playing) ready?.pause();
    else void ready?.play();
  }
  return <section id={id} ref={ref} hidden={hidden} className="studio-player" data-inline={!!onExpand} aria-label={m.studio_player_title()}>
    <div className="studio-player-heading">
      <h3>{m.studio_player_title()}</h3>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => {
        ready?.pause();
        onLocate((ready?.position() ?? position) * 1000);
      }}>{m.studio_player_locate()}</Button>
    </div>
    <div className="studio-player-viewport">
      <div className="studio-player-stage">
        <canvas ref={canvas} aria-label={m.studio_player_title()} />
        {disabled ? <p role="status">{!playable ? m.chart_unsupported()
          : failed ? m.ui_author_draft_preview_failed() : m.chart_preview_loading()}</p> : null}
      </div>
    </div>
    {silent ? <p role="status" className="studio-player-error text-muted-foreground">{m.studio_player_audio_error()}</p> : null}
    <div className="studio-player-time">
      <span>{!audio || silent ? m.studio_player_silent() :
        `${m.chart_audio()} ${readout(Math.min(audioDuration || Infinity, Math.max(0, position - leadIn)))}`}</span>
      <span>{m.stats_chart()} {readout(Math.min(position, duration))} / {readout(duration)}</span>
    </div>
    <div className="studio-player-timeline" title={m.chart_preview_density()}>
      <svg aria-hidden="true" viewBox={`0 0 ${density.width} 32`} preserveAspectRatio="none">
        <path d={density.path} stroke="currentColor" strokeWidth=".7" />
      </svg>
      {range ? <span className="studio-player-range" style={{ left: percent(range.start), width: percent(range.end - range.start) }} /> : null}
      <span className="studio-player-position" style={{ left: percent(position) }} />
      <input type="range" aria-label={m.chart_seek()} aria-valuetext={readout(position)} min={0} max={duration}
        aria-keyshortcuts="Space ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight"
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          if (event.key === " ") {
            event.preventDefault();
            if (!event.repeat) togglePlayback();
          } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const direction = event.key === "ArrowLeft" ? -1 : 1;
            if (event.shiftKey) ready?.stepMeasure(direction);
            else ready?.stepPosition(direction);
          }
        }}
        step={0.001} value={Math.min(position, duration)} disabled={disabled} onChange={event => ready?.seek(Number(event.target.value))} />
    </div>
    <div className="studio-player-transport">
      <div className="studio-player-controls" role="group" aria-label={m.chart_preview_controls()}>
        <Button type="button" variant="ghost" size="icon-touch" title={m.chart_preview_previous_measure()}
          aria-label={m.chart_preview_previous_measure()} disabled={disabled} onClick={() => ready?.stepMeasure(-1)}>
          <SkipBackIcon aria-hidden="true" />
        </Button>
        <Button type="button" className="studio-player-toggle" size="icon-touch"
          title={playbackLabel} aria-label={playbackLabel} disabled={disabled}
          onClick={togglePlayback}>
          {playing ? <PauseIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
        </Button>
        <Button type="button" variant="ghost" size="icon-touch" title={m.chart_preview_next_measure()}
          aria-label={m.chart_preview_next_measure()} disabled={disabled} onClick={() => ready?.stepMeasure(1)}>
          <SkipForwardIcon aria-hidden="true" />
        </Button>
        <Select aria-label={m.chart_preview_rate()} value={rate} disabled={disabled} onChange={event => {
          const next = Number(event.target.value);
          setRate(next); ready?.setRate(next);
        }}>
          {PREVIEW_RATES.map(speed => <option key={speed} value={speed}>{speed}×</option>)}
        </Select>
        <Button type="button" variant="ghost" size="icon-touch" disabled={disabled || !audio || silent}
          aria-label={muteLabel} title={muteLabel} onClick={() => { ready?.setVolume(muted ? 0.8 : 0); setMuted(!muted); }}>
          {muted ? <VolumeXIcon aria-hidden="true" /> : <Volume2Icon aria-hidden="true" />}
        </Button>
      </div>
      <div className="studio-player-controls studio-player-loop" role="group" aria-label={m.chart_preview_practice()}>
        <Button type="button" variant="outline" size="sm" disabled={disabled}
          title={m.chart_preview_set_a()} aria-label={m.chart_preview_set_a()} onClick={() => mark("start")}>
          A {range ? readout(range.start) : "—"}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={disabled}
          title={m.chart_preview_set_b()} aria-label={m.chart_preview_set_b()} onClick={() => mark("end")}>
          B {range ? readout(range.end) : "—"}
        </Button>
        <Button type="button" variant={loop ? "default" : "outline"} size="sm" disabled={disabled}
          title={m.chart_preview_loop()} aria-label={m.chart_preview_loop()} aria-pressed={loop}
          onClick={() => chooseRange(range ?? initialPreviewRange(ready?.position() ?? position, duration), !loop)}>
          {m.studio_player_loop()}
        </Button>
        {range ? <Button type="button" variant="ghost" size="icon-touch" disabled={disabled}
          title={m.chart_preview_clear_range()} aria-label={m.chart_preview_clear_range()} onClick={() => chooseRange(null)}>
          <XIcon aria-hidden="true" />
        </Button> : null}
      </div>
    </div>
    {onExpand && <Button type="button" variant="outline" size="icon-touch" className="studio-player-expand"
      aria-label={m.studio_expand_preview()} title={m.studio_expand_preview()} onClick={onExpand}>
      <MaximizeIcon aria-hidden="true" />
    </Button>}
    {onBack && <Button variant="secondary" type="button" className="studio-player-back" onClick={onBack}>
      <ArrowLeftIcon />{m.studio_edit_back()}
    </Button>}
  </section>;
}

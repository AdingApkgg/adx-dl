import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";
import { CHART_AUDIO_ACCEPT } from "@/shared/chart-audio";
import type { CueMode } from "../author/studio-cues";
import { alignedFirst, type Peaks, tapTempo, type TimingGuide } from "../author/studio-timing";
import type { PreviewRange } from "../lib/chart-preview-practice";
import { StudioWaveform } from "./studio-waveform";
import { CrosshairIcon, FileMusicIcon, MetronomeIcon, MinusIcon, Music2Icon, PauseIcon, PlayIcon, PlusIcon, RefreshCwIcon, Settings2Icon, StopIcon, XIcon } from "./ui/icons";
import "./studio-timing-bar.css";

export type StudioDesk = {
  host: HTMLDivElement | null;
  first: number;
  cursor?: number;
  following: boolean;
  editable: boolean;
  locked: boolean;
  setFirst(seconds: number): void;
  setTempo(bpm: number): void;
  setFollowing(value: boolean): void;
  attach(file: File): void;
  example?(): void;
  move(time: number, nearest: boolean): void;
  playing(value: boolean): void;
};

type Props = {
  desk: StudioDesk;
  open: boolean;
  setOpen(value: boolean): void;
  audio: File | null;
  peaks?: Peaks;
  guide: TimingGuide | null;
  min: number;
  max: number;
  position: number;
  origin: number;
  start?: number;
  playing: boolean;
  rate: number;
  range: PreviewRange | null;
  cue: CueMode;
  setCue(value: CueMode): void;
  stop(): void;
  toggle(): void;
  scrub(time: number, pin: boolean): void;
  disabled: boolean;
  silent: boolean;
};

const widths = [20, 16, 12, 10, 8, 6, 4, 2, 1, 0.5, 0.25];
export function StudioTimingBar(props: Props) {
  const { desk, audio, playing, position, origin, disabled, silent, cue, setCue } = props;
  const { open, setOpen } = props;
  const [zoom, setZoom] = useState(4);
  const [taps, setTaps] = useState<ReturnType<typeof tapTempo>>({ times: [], bpm: null });
  const [draft, setDraft] = useState<string>();
  const panelId = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const offset = useRef<HTMLDivElement>(null);
  const cancelDraft = useRef(false);
  const { first, locked, editable, following, setFollowing } = desk;
  const ms = Math.round(first * 1000);
  const adjustZoom = (direction: number) => setZoom(i => Math.max(0, Math.min(i + direction, widths.length - 1)));
  const set = (value: number) => {
    if (!locked && Number.isFinite(value) && Math.abs(value) <= 3600) desk.setFirst(value);
  };
  const wheel = useEffectEvent((event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || !event.deltaY) return;
    event.preventDefault();
    set((ms - Math.sign(event.deltaY) * (event.shiftKey ? 1 : 10)) / 1000);
  });
  useEffect(() => {
    const element = offset.current;
    const scroll = (event: WheelEvent) => wheel(event);
    element?.addEventListener("wheel", scroll, { passive: false });
    return () => element?.removeEventListener("wheel", scroll);
  }, []);
  useEffect(() => {
    if (!open) return;
    function outside(event: globalThis.PointerEvent) {
      if (event.target instanceof Element && event.target.closest(".studio-player, .simai-play")) return;
      if (!bar.current?.contains(event.target as Node)) setOpen(false);
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      cancelDraft.current = true;
      trigger.current?.focus({ preventScroll: true });
      cancelDraft.current = false;
      setDraft(undefined);
      setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", dismiss, true);
    };
  }, [open, setOpen]);
  function commitOffset() {
    if (draft && !cancelDraft.current && /^[-+]?\d+$/.test(draft)) set(Number(draft) / 1000);
    setDraft(undefined);
  }
  const zoomTools = <div className="studio-zoom">
    <button type="button" disabled={zoom === 0} title={m.studio_zoom_out()} aria-label={m.studio_zoom_out()}
      onClick={() => adjustZoom(-1)}><MinusIcon /></button>
    <button type="button" title={m.studio_wave_hint()} onClick={() => setZoom(4)}>{widths[zoom]}s</button>
    <button type="button" disabled={zoom === widths.length - 1} title={m.studio_zoom_in()} aria-label={m.studio_zoom_in()}
      onClick={() => adjustZoom(1)}><PlusIcon /></button>
  </div>;
  const cues = <div className="studio-cues">
    <button type="button" aria-pressed={cue === "beat"} onClick={() => setCue(cue === "beat" ? "off" : "beat")}>
      <MetronomeIcon />{m.studio_beat_cue()}
    </button>
    <button type="button" aria-pressed={cue === "note"} onClick={() => setCue(cue === "note" ? "off" : "note")}>
      <Music2Icon />{m.studio_note_cue()}
    </button>
  </div>;
  const audioLabel = !audio ? m.studio_open_audio() : m.studio_replace_audio();
  const changeAudio = <button className="studio-track-file" type="button" title={audio?.name || audioLabel}
    disabled={locked} aria-label={audioLabel} onClick={() => input.current?.click()}>
    <FileMusicIcon /><span>{audio && !silent && !props.peaks ? m.studio_wave_loading() : audio?.name || audioLabel}</span>
  </button>;
  const nudge = (step: number) => <button type="button" disabled={locked} aria-label={`${step > 0 ? "+" : ""}${step} ms`}
    onClick={() => set((ms + step) / 1000)}>{step > 0 ? "+" : "−"}{Math.abs(step)}</button>;
  const reset = () => setTaps({ times: [], bpm: null });
  return <div className="studio-timing-bar" ref={bar} data-open={open} data-audio={!!audio}>
    <input ref={input} aria-label={audioLabel} type="file" hidden accept={CHART_AUDIO_ACCEPT} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) desk.attach(file);
    }} />
    <div className="studio-timing-tools">
      {desk.example && <button className="studio-example" type="button" disabled={locked}
        onClick={desk.example}>{m.studio_demo()}</button>}
      {changeAudio}
      <button type="button" className="studio-return" disabled={disabled || props.start === undefined}
        onClick={props.stop} aria-label={m.studio_stop()} title={m.studio_stop()}><StopIcon weight="fill" /></button>
      <div ref={offset} className="studio-offset">
        <span>{m.studio_offset()}</span>
        {nudge(-10)}
        <button type="button" onClick={() => setOpen(true)} title={m.studio_offset_ms()}>{ms} ms</button>
        {nudge(10)}
      </div>
      <div className="studio-tools-wide">{cues}{zoomTools}</div>
      <button className="studio-follow" type="button" aria-pressed={following} title={m.studio_follow_play()}
        aria-label={m.studio_follow_play()} onClick={() => setFollowing(!following)}>
        <CrosshairIcon weight={following ? "bold" : "regular"} /><span>{m.studio_follow()}</span>
      </button>
      <button className="studio-sync" type="button" aria-controls={panelId} aria-expanded={open}
        ref={trigger} onClick={() => {
          if (!open && document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
          setOpen(!open);
        }}>
        <Settings2Icon />{m.studio_precision()}
      </button>
    </div>
    <StudioWaveform min={props.min} max={props.max} cursor={desk.cursor} peaks={props.peaks}
      position={position} origin={origin} guide={props.guide} range={props.range} start={props.start}
      disabled={disabled} span={widths[zoom]} toggle={props.toggle}
      seek={time => props.scrub(time, open)} zoom={adjustZoom} />
    {open && <div className="studio-sync-panel" id={panelId} role="group" aria-label={m.studio_precision()}>
      <div className="studio-sync-head">
        <button type="button" className="studio-sync-play" disabled={disabled}
          aria-label={playing ? m.chart_pause() : m.chart_play()} onClick={props.toggle}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <strong>{m.studio_precision()}</strong><p>{m.studio_sync_description()}</p>
        <button type="button" aria-label={m.studio_close_panel()} onClick={() => setOpen(false)}><XIcon /></button>
      </div>
      <div className="studio-sync-groups">
        <div className="studio-tools-small">{changeAudio}{cues}{zoomTools}</div>
        <div className="studio-fine">
          {nudge(-10)}{nudge(-1)}
          <label>
            <input aria-label={m.studio_offset_ms()} value={draft ?? ms} inputMode="numeric"
              onChange={event => setDraft(event.target.value)} onBlur={commitOffset} disabled={locked}
              onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
            ms
          </label>
          {nudge(1)}{nudge(10)}
        </div>
        <div className="studio-align">
          <button type="button" disabled={!editable || disabled || !audio || silent}
            onClick={() => set(Math.round((position - origin) * 1000) / 1000)}>
            {m.studio_align_first()}
          </button>
          <button type="button" disabled={!editable || disabled || !audio || silent || desk.cursor === undefined}
            onClick={() => { if (desk.cursor !== undefined) set(alignedFirst(first, desk.cursor, position)); }}>
            {m.studio_align_cursor()}
          </button>
        </div>
        <div className="studio-taps">
          <button type="button" className="studio-tap" aria-label={m.studio_measure_bpm()} title={m.studio_bpm_hint()}
            onClick={() => setTaps(tapTempo(taps.times, performance.now(), playing ? props.rate : 1))}>
            {taps.bpm ? `${taps.bpm.toFixed(1)} BPM` : taps.times.length ? "Tap ×1" : m.studio_measure_bpm()}
          </button>
          <button type="button" aria-label={m.studio_reset_bpm()} title={m.studio_reset_bpm()}
            onClick={reset} disabled={!taps.times.length}><RefreshCwIcon /></button>
          <button type="button" disabled={!editable || !taps.bpm || taps.bpm > 999} title={m.studio_bpm_hint()}
            onClick={() => { if (taps.bpm) desk.setTempo(taps.bpm); }}>{m.studio_apply_bpm()}</button>
        </div>
      </div>
    </div>}
  </div>;
}

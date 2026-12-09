import { useEffect, useId, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";
import { getLocale } from "@/paraglide/runtime.js";
import { htmlLang } from "@/shared/i18n/locale";
import type { PanelSerial } from "./panel-serial";
import { startPlayCalibrationAudio } from "./play-calibration-audio";
import type { PlayCalibrationClockSource } from "./play-calibration-clock";
import { PLAY_CALIBRATION, type PlayCalibrationResult } from "./play-calibration";
import { PLAY_CHART_PROFILE_LIMITS, type PlayChartProfile } from "./play-chart-profile";
import type { PlaySettings } from "./play-storage";
import styles from "./play-tuning.module.css";

export type PlayTuningProps = {
  settings: Readonly<PlaySettings>;
  profile: PlayChartProfile | null;
  onApplyOffset: (offsetMs: number) => void;
  onProfileChange: (profile: PlayChartProfile | null) => void;
  /** Reserved for panel integrations. This take only reads its own keyboard and pointer inputs. */
  panel?: PanelSerial;
};

type CalibrationState =
  | { kind: "idle" | "starting" | "cancelled" | "audio" | "interrupted" }
  | { kind: "running"; count: number }
  | { kind: "result"; offsetMs: number; used: number; source: PlayCalibrationClockSource }
  | Extract<PlayCalibrationResult, { kind: "rejected" }>
  | { kind: "applied"; offsetMs: number };
type ActiveTake = { audio?: ReturnType<typeof startPlayCalibrationAudio> };

function calibrationStatus(state: CalibrationState, formatOffset: (value: number) => string) {
  switch (state.kind) {
    case "idle": return null;
    case "starting": return m.play_tuning_starting();
    case "running": return m.play_tuning_running();
    case "cancelled": return m.play_tuning_cancelled();
    case "audio": return m.play_tuning_audio_unavailable();
    case "interrupted": return m.play_tuning_interrupted();
    case "result": return m.play_tuning_proposal({ value: formatOffset(state.offsetMs), count: state.used });
    case "rejected": return state.reason === "samples" ? m.play_tuning_too_few() : m.play_tuning_unstable();
    case "applied": return m.play_tuning_applied({ value: formatOffset(state.offsetMs) });
  }
}

function FollowBeatCalibration({ offsetMs, formatOffset, onApplyOffset }: {
  offsetMs: number;
  formatOffset: (value: number) => string;
  onApplyOffset: PlayTuningProps["onApplyOffset"];
}) {
  const id = useId();
  const takeRef = useRef<ActiveTake | null>(null);
  const tapButton = useRef<HTMLButtonElement>(null);
  const actionButton = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<CalibrationState>({ kind: "idle" });
  const running = state.kind === "running";
  const busy = running || state.kind === "starting";

  useEffect(() => () => {
    const take = takeRef.current;
    takeRef.current = null;
    take?.audio?.stop();
  }, []);

  useEffect(() => {
    if (running && document.activeElement === actionButton.current) tapButton.current?.focus({ preventScroll: true });
  }, [running]);

  function end(next: CalibrationState) {
    const take = takeRef.current;
    takeRef.current = null;
    take?.audio?.stop();
    if (document.activeElement === tapButton.current) actionButton.current?.focus({ preventScroll: true });
    setState(next);
  }

  function start() {
    if (takeRef.current) return;
    const take: ActiveTake = {};
    takeRef.current = take;
    actionButton.current?.focus({ preventScroll: true });
    setState({ kind: "starting" });
    try {
      // Start audio synchronously from the click, not from an effect or after a promise.
      take.audio = startPlayCalibrationAudio({
        onReady: () => { if (takeRef.current === take) setState({ kind: "running", count: 0 }); },
        onTap: count => { if (takeRef.current === take) setState({ kind: "running", count }); },
        onFinish: (result, source) => {
          if (takeRef.current === take) end(result.kind === "result" ? { ...result, source } : result);
        },
        onError: kind => { if (takeRef.current === take) end({ kind }); },
      });
      if (takeRef.current !== take) take.audio.stop();
    } catch {
      if (takeRef.current === take) end({ kind: "audio" });
    }
  }

  const progress = state.kind === "running" ? m.play_tuning_count({ count: state.count, total: PLAY_CALIBRATION.measuredBeats }) : null;
  return (
    <section aria-labelledby={`${id}-title`} className={styles.card}>
      <h3 id={`${id}-title`}>{m.play_tuning_calibration()}</h3>
      <p id={`${id}-hint`} className={styles.hint}>{m.play_tuning_calibration_hint()}</p>
      <p className={styles.current}>{m.play_tuning_current({ value: formatOffset(offsetMs) })}</p>
      <div role="status" className={styles.status}>
        {calibrationStatus(state, formatOffset)}
        {state.kind === "result" && state.source === "latency" && <div className={styles.hint}>{m.play_tuning_estimate()}</div>}
      </div>
      {state.kind === "running" && <div className={styles.progress}>
        <progress aria-label={progress ?? undefined} max={PLAY_CALIBRATION.measuredBeats} value={state.count} />
        <span aria-hidden="true">{progress}</span>
      </div>}
      <div className={styles.actions}>
        <button ref={actionButton} type="button" className={busy ? styles.button : styles.primary}
          onKeyDown={event => { if (event.repeat && (event.key === " " || event.key === "Enter")) event.preventDefault(); }}
          onClick={busy ? () => end({ kind: "cancelled" }) : start}>
          {busy ? m.play_tuning_stop() : state.kind === "idle" ? m.play_tuning_start() : m.play_tuning_try_again()}
        </button>
        {running && <button ref={tapButton} type="button" className={styles.tap} aria-describedby={`${id}-hint`}
          onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.focus({ preventScroll: true });
            takeRef.current?.audio?.tap(event.timeStamp, "pointer");
          }}
          onKeyDown={event => {
            if (document.activeElement !== event.currentTarget || (event.key !== " " && event.key !== "Enter") || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!event.repeat) takeRef.current?.audio?.tap(event.timeStamp, "keyboard");
          }}>
          {m.play_tuning_tap()}
        </button>}
        {state.kind === "result" && <button type="button" className={styles.primary} onClick={() => {
          onApplyOffset(state.offsetMs);
          setState({ kind: "applied", offsetMs: state.offsetMs });
          actionButton.current?.focus({ preventScroll: true });
        }}>{m.play_tuning_apply()}</button>}
      </div>
    </section>
  );
}

const profileFields = [
  { key: "offsetMs", override: m.play_tuning_override_offset, label: m.play_settings_offset },
  { key: "volume", override: m.play_tuning_override_volume, label: m.play_settings_volume },
] as const;

/** Calibration saves only on confirmation; the route owns the persistence and scope of chart overrides. */
export function PlayTuning({ settings, profile, onApplyOffset, onProfileChange }: PlayTuningProps) {
  const id = useId();
  const locale = htmlLang(getLocale());
  const milliseconds = new Intl.NumberFormat(locale, { style: "unit", unit: "millisecond", maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const formatOffset = (value: number) => milliseconds.format(value);
  const update = (key: keyof PlayChartProfile, value?: number) => {
    const next = { ...profile };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onProfileChange(next.offsetMs === undefined && next.volume === undefined ? null : next);
  };

  return (
    <div className={styles.tuning} role="group" aria-label={m.play_tuning_title()}>
      <FollowBeatCalibration offsetMs={settings.offsetMs} formatOffset={formatOffset} onApplyOffset={onApplyOffset} />
      <section aria-labelledby={`${id}-title`} className={styles.card}>
        <h3 id={`${id}-title`}>{m.play_tuning_chart()}</h3>
        <p className={styles.hint}>{m.play_tuning_chart_hint()}</p>
        <div className={styles.fields}>
          {profileFields.map(({ key, label, override }) => {
            const sliderId = `${id}-${key}`;
            const global = settings[key];
            const value = profile?.[key];
            const format = key === "offsetMs" ? formatOffset : (number: number) => percent.format(number / 100);
            const { min, max } = PLAY_CHART_PROFILE_LIMITS[key];
            return <div className={styles.field} key={key}>
              <label className={styles.toggle}>
                <input type="checkbox" checked={value !== undefined} aria-describedby={value === undefined ? `${sliderId}-global` : undefined}
                  onChange={event => update(key, event.currentTarget.checked ? global : undefined)} />
                <span>{override()}</span>
              </label>
              {value === undefined ? <p id={`${sliderId}-global`} className={styles.hint}>
                {m.play_tuning_inherits({ value: format(global) })}
              </p> : <>
                <div className={styles.fieldValue}>
                  <label htmlFor={sliderId}>{label()}</label>
                  <span aria-hidden="true">{format(value)}</span>
                </div>
                <input id={sliderId} type="range" min={min} max={max} step={1} value={value} aria-valuetext={format(value)}
                  onChange={event => update(key, event.currentTarget.valueAsNumber)} />
              </>}
            </div>;
          })}
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.button} disabled={profile?.offsetMs === undefined && profile?.volume === undefined}
            onClick={() => onProfileChange(null)}>{m.play_tuning_clear()}</button>
        </div>
      </section>
    </div>
  );
}

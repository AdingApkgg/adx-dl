import { type ReactNode, useId, useState } from "react";
import {
  EyeIcon,
  HistoryIcon,
  RotateCcwIcon,
  Settings2Icon,
  UsbIcon,
  Volume2Icon,
} from "@/client/components/ui/icons";
import { m } from "@/paraglide/messages.js";
import { getLocale } from "@/paraglide/runtime.js";
import { htmlLang } from "@/shared/i18n/locale";
import type { PanelSerial } from "./panel-serial";
import { PlayPanelSettings } from "./play-panel-settings";
import {
  DEFAULT_PLAY_SETTINGS,
  normalizePlaySettings,
  type PlaySettings,
} from "./play-storage";
import styles from "./play-settings.module.css";

export type PlaySettingsPanelProps = {
  settings: PlaySettings;
  onChange: (settings: PlaySettings) => void;
  previewCover?: ReactNode;
  panel?: PanelSerial;
  tuning?: ReactNode;
  controls?: ReactNode;
  appearance?: ReactNode;
  backup?: ReactNode;
};

const categories = [
  { key: "timing", label: m.play_settings_timing, Icon: Settings2Icon },
  { key: "audio", label: m.play_settings_audio, Icon: Volume2Icon },
  { key: "display", label: m.play_settings_display, Icon: EyeIcon },
  { key: "panel", label: m.play_panel_title, Icon: UsbIcon },
  { key: "controls", label: m.play_controls_title, Icon: Settings2Icon },
  { key: "backup", label: m.play_settings_backup_title, Icon: HistoryIcon },
] as const;

type Category = (typeof categories)[number]["key"];
type NumberSetting = Exclude<keyof PlaySettings, "line" | "feedback" | "panelButtons">;
type SliderFields = {
  label: string;
  min: number;
  max: number;
  step: number;
  displayValue: string;
} & ({ hint: string; describedBy?: never } | { hint?: never; describedBy: string });

function SettingSlider({ label, hint, describedBy, value, displayValue, min, max, step, onChange }: SliderFields & {
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className={styles.setting}>
      <div className={styles.settingTop}>
        <label htmlFor={id}>{label}</label>
        <span aria-hidden="true" className={styles.readout}>{displayValue}</span>
      </div>
      {hint && <p id={hintId} className={styles.hint}>{hint}</p>}
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-describedby={describedBy ?? hintId}
        aria-valuetext={displayValue}
        className={styles.range}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </div>
  );
}

const previewMarkers = Array.from({ length: 8 }, (_, index) => {
  const angle = (index + 0.5) * Math.PI / 4;
  return { x: 100 + 79 * Math.cos(angle), y: 100 + 79 * Math.sin(angle) };
});

function AppearancePreview({ brightness, line, feedback, cover }: Pick<PlaySettings, "brightness" | "line" | "feedback"> & { cover?: ReactNode }) {
  const captionId = useId();

  return (
    <figure className={styles.preview} aria-labelledby={captionId}>
      <figcaption id={captionId} className={styles.previewLabel}>{m.play_settings_preview()}</figcaption>
      <div className={styles.playfield} aria-hidden="true" inert>
        <div className={styles.previewBackground} style={{ opacity: brightness / 100 }}>{cover}</div>
        <svg className={styles.previewOverlay} viewBox="0 0 200 200" fill="none" aria-hidden="true">
          {line === "simple" && <circle data-preview-part="ring" className={styles.previewRing} cx="100" cy="100" r="79" />}
          {line !== "blind" && <g data-preview-part="markers" className={styles.previewMarkers}>
            {previewMarkers.map(({ x, y }) => <circle key={`${x},${y}`} cx={x} cy={y} r="3" />)}
          </g>}
          <circle className={styles.previewNote} cx="132" cy="67" r="9" />
          <circle className={styles.previewNoteAlt} cx="65" cy="126" r="7" />
        </svg>
        {feedback && <span data-preview-part="feedback" className={styles.previewFeedback}>{m.play_history_perfect()}</span>}
      </div>
    </figure>
  );
}

/** Emits edits immediately. The game owner snapshots settings when starting a run. */
export function PlaySettingsPanel({ settings, onChange, previewCover, panel, tuning, controls, appearance, backup }: PlaySettingsPanelProps) {
  const id = useId();
  const [selected, setCategory] = useState<Category>("timing");
  const available = categories.filter(({ key }) => (key !== "panel" || panel) && (key !== "controls" || controls) && (key !== "backup" || backup));
  const category = available.some(({ key }) => key === selected) ? selected : "timing";
  const panelId = `${id}-panel`;
  const calibrationId = `${id}-calibration`;
  const lineId = `${id}-line`;
  const lineHintId = `${id}-line-hint`;
  const feedbackHintId = `${id}-feedback-hint`;
  const locale = htmlLang(getLocale());
  const values = normalizePlaySettings(settings);
  const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const milliseconds = new Intl.NumberFormat(locale, { style: "unit", unit: "millisecond", maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const formatPercent = (value: number) => percent.format(value / 100);
  const formatFrames = (value: number) => m.play_settings_frames({ value: decimal.format(value) });
  const update = <K extends keyof PlaySettings>(key: K, value: PlaySettings[K]) => {
    onChange(normalizePlaySettings({ ...values, [key]: value }));
  };
  const slider = (key: NumberSetting, fields: SliderFields) => (
    <SettingSlider {...fields} value={values[key]} onChange={(value) => update(key, value)} />
  );
  return (
    <div className={styles.settings}>
      <div className={styles.settingsBar}>
        <p className={styles.settingsNote}><HistoryIcon aria-hidden="true" />{m.play_settings_next_run()}</p>
        <button className={styles.reset} type="button" onClick={() => onChange({ ...DEFAULT_PLAY_SETTINGS })}>
          <RotateCcwIcon aria-hidden="true" />{m.play_settings_reset()}
        </button>
      </div>
      <div className={styles.categories} role="group" aria-label={m.play_settings_title()}>
        {available.map(({ key, label, Icon }) => (
          <button key={key} id={`${id}-${key}`} type="button" aria-pressed={category === key} aria-controls={panelId}
            className={styles.category} onClick={() => setCategory(key)}>
            <Icon aria-hidden="true" />{label()}
          </button>
        ))}
      </div>
      <section id={panelId} aria-labelledby={`${id}-${category}`} className={styles.panel}>
        {category === "timing" && (
          <div className={styles.settingsGrid}>
            {slider("speed", {
              label: m.play_settings_speed(), hint: m.play_settings_speed_hint(),
              min: 1, max: 10, step: 0.1, displayValue: decimal.format(values.speed),
            })}
            {slider("offsetMs", {
              label: m.play_settings_offset(), hint: m.play_settings_offset_hint(),
              min: -250, max: 250, step: 1, displayValue: milliseconds.format(values.offsetMs),
            })}
            {slider("judgeA", {
              label: m.play_settings_judge_a(), describedBy: calibrationId,
              min: -2, max: 2, step: 0.05, displayValue: formatFrames(values.judgeA),
            })}
            {slider("judgeB", {
              label: m.play_settings_judge_b(), describedBy: calibrationId,
              min: -2, max: 2, step: 0.05, displayValue: formatFrames(values.judgeB),
            })}
            <p id={calibrationId} className={`${styles.hint} ${styles.calibration}`}>{m.play_settings_calibration_note()}</p>
          </div>
        )}
        {category === "timing" && tuning}
        {category === "controls" && controls}
        {category === "backup" && backup}
        {category === "audio" && (
          <div className={styles.settingsGrid}>
            {slider("volume", {
              label: m.play_settings_volume(), hint: m.play_settings_volume_hint(),
              min: 0, max: 100, step: 1, displayValue: formatPercent(values.volume),
            })}
            {slider("hitVolume", {
              label: m.play_settings_hit_volume(), hint: m.play_settings_hit_volume_hint(),
              min: 0, max: 100, step: 1, displayValue: formatPercent(values.hitVolume),
            })}
            {slider("guideVolume", {
              label: m.play_settings_guide_volume(), hint: m.play_settings_guide_volume_hint(),
              min: 0, max: 100, step: 1, displayValue: formatPercent(values.guideVolume),
            })}
          </div>
        )}
        {category === "panel" && panel && <PlayPanelSettings panel={panel} panelButtons={values.panelButtons}
          onMappingChange={enabled => update("panelButtons", enabled)} />}
        {category === "display" && (
          <div className={styles.displayGrid}>
            <div className={styles.displayControls}>
              {slider("brightness", {
                label: m.play_settings_brightness(), hint: m.play_settings_brightness_hint(),
                min: 0, max: 40, step: 1, displayValue: formatPercent(values.brightness),
              })}
              <div className={styles.setting}>
                <label htmlFor={lineId}>{m.play_settings_line()}</label>
                <p className={styles.hint} id={lineHintId}>{m.play_settings_line_hint()}</p>
                <select id={lineId} value={values.line} aria-describedby={lineHintId} className={styles.select} onChange={(event) => {
                  const next = event.currentTarget.value;
                  if (next === "simple" || next === "noLine" || next === "blind") update("line", next);
                }}>
                  <option value="simple">{m.play_settings_line_simple()}</option>
                  <option value="noLine">{m.play_settings_line_none()}</option>
                  <option value="blind">{m.play_settings_line_blind()}</option>
                </select>
              </div>
              <div className={styles.setting}>
                <label className={styles.feedback}>
                  <span>{m.play_settings_feedback()}</span>
                  <input className={styles.checkbox} type="checkbox" checked={values.feedback}
                    aria-describedby={feedbackHintId} onChange={(event) => update("feedback", event.currentTarget.checked)} />
                </label>
                <p className={styles.hint} id={feedbackHintId}>{m.play_settings_feedback_hint()}</p>
              </div>
            </div>
            <AppearancePreview brightness={values.brightness} line={values.line} feedback={values.feedback} cover={previewCover} />
          </div>
        )}
        {category === "display" && appearance}
      </section>
    </div>
  );
}

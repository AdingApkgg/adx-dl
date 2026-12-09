import { useEffect, useId, useState } from "react";
import {
  NOTE_APPEARANCE_MAX_SCALE,
  NOTE_APPEARANCE_MIN_SCALE,
} from "@lxns-network/maimai-chart-engine";
import { Button } from "@/client/components/ui/button";
import { m } from "@/paraglide/messages.js";
import { getLocale } from "@/paraglide/runtime.js";
import { htmlLang } from "@/shared/i18n/locale";
import {
  DEFAULT_PLAY_APPEARANCE,
  loadPlayAppearance,
  normalizePlayAppearance,
  type PlayAppearance,
  savePlayAppearance,
} from "./play-appearance-storage";
import styles from "./play-appearance.module.css";

export { type PlayAppearance, toPlayNoteAppearance } from "./play-appearance-storage";

export type PlayAppearanceControls = {
  appearance: PlayAppearance;
  setAppearance(appearance: PlayAppearance): void;
  storageFailed: boolean;
};

export function usePlayAppearance(): PlayAppearanceControls {
  const [appearance, setCurrent] = useState<PlayAppearance>(DEFAULT_PLAY_APPEARANCE);
  const [storageFailed, setStorageFailed] = useState(false);
  // SSR and the first hydration render agree; only the mounted player reads this device's settings.
  useEffect(() => { setCurrent(loadPlayAppearance()); }, []);

  return {
    appearance,
    setAppearance(next) {
      const normalized = normalizePlayAppearance(next);
      setCurrent(normalized);
      setStorageFailed(!savePlayAppearance(normalized));
    },
    storageFailed,
  };
}

const scaleFields = [
  ["tapScale", m.play_appearance_tap_scale],
  ["touchScale", m.play_appearance_touch_scale],
  ["slideScale", m.play_appearance_slide_scale],
] as const;

export function PlayAppearancePanel({ appearance, setAppearance, storageFailed }: PlayAppearanceControls) {
  const id = useId();
  const hintId = `${id}-hint`;
  const skinId = `${id}-skin`;
  const percent = new Intl.NumberFormat(htmlLang(getLocale()), { style: "percent" });

  return (
    <fieldset className={styles.group} aria-describedby={hintId}>
      <legend>{m.play_appearance_title()}</legend>
      <p className={styles.hint} id={hintId}>{m.play_appearance_hint()}</p>
      <div className={styles.settings}>
        <div className={styles.setting}>
          <label htmlFor={skinId}>{m.play_appearance_skin()}</label>
          <select id={skinId} value={appearance.skin} onChange={(event) => {
            const skin = event.currentTarget.value;
            if (skin === "classic" || skin === "contrast") setAppearance({ ...appearance, skin });
          }}>
            <option value="classic">{m.play_appearance_skin_classic()}</option>
            <option value="contrast">{m.play_appearance_skin_contrast()}</option>
          </select>
        </div>
        {scaleFields.map(([field, label]) => {
          const fieldId = `${id}-${field}`;
          const readout = percent.format(appearance[field]);
          return <div className={styles.setting} key={field}>
            <div className={styles.readout}>
              <label htmlFor={fieldId}>{label()}</label>
              <span aria-hidden="true">{readout}</span>
            </div>
            <input
              id={fieldId}
              type="range"
              min={NOTE_APPEARANCE_MIN_SCALE}
              max={NOTE_APPEARANCE_MAX_SCALE}
              step={0.01}
              aria-valuetext={readout}
              value={appearance[field]}
              onChange={(event) => setAppearance({ ...appearance, [field]: event.currentTarget.valueAsNumber })}
            />
          </div>;
        })}
      </div>
      <div>
        <Button type="button" size="sm" variant="outline" onClick={() => setAppearance({ ...DEFAULT_PLAY_APPEARANCE })}>
          {m.play_appearance_reset()}
        </Button>
      </div>
      {storageFailed && <p role="alert" className={styles.hint}>{m.play_appearance_storage_failed()}</p>}
    </fieldset>
  );
}

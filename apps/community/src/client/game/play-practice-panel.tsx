import { useLayoutEffect, useState } from "react";
import { Button } from "@/client/components/ui/button";
import { m } from "@/paraglide/messages.js";
import { MAX_PLAYBACK_RATE, MIN_PLAYBACK_RATE, type PlayRunOptions } from "./play-run-options";
import styles from "./play-deck.module.css";

type Draft = { start: string; end: string; rate: string; allBreak: boolean; allEx: boolean; slideHeads: boolean; slideTracks: boolean };
const empty: Draft = { start: "0", end: "", rate: "1", allBreak: false, allEx: false, slideHeads: true, slideTracks: true };
const storageKey = "astrodx.play.practice.v1";
const maxSeconds = 3600;

function readDrafts(): Record<string, Partial<Draft>> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw || raw.length > 12_000) return {};
    const data = JSON.parse(raw);
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch { /* A blocked store does not stop a practice run. */ }
  return {};
}

function validField(value: unknown, fallback: string): string {
  return typeof value === "string" && /^\d{0,4}(\.\d{0,3})?$/.test(value) ? value : fallback;
}

export function PlayPracticePanel({ scope, onStart }: { scope: string; onStart: (options: PlayRunOptions) => void }) {
  const [draft, setDraft] = useState(empty);
  useLayoutEffect(() => {
    const saved = readDrafts()[scope];
    if (saved) setDraft({
      start: validField(saved.start, empty.start), end: validField(saved.end, empty.end), rate: validField(saved.rate, empty.rate),
      allBreak: saved.allBreak === true, allEx: saved.allEx === true, slideHeads: saved.slideHeads !== false, slideTracks: saved.slideTracks !== false,
    });
    else setDraft(empty);
  }, [scope]);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    const next = { ...draft, [key]: value };
    setDraft(next);
    try {
      const rest = readDrafts();
      delete rest[scope];
      localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries([[scope, next], ...Object.entries(rest).slice(0, 19)])));
    } catch { /* A blocked store does not stop a practice run. */ }
  }

  const start = Number(draft.start);
  const end = draft.end === "" ? undefined : Number(draft.end);
  const rate = Number(draft.rate);
  const valid = Boolean(draft.start) && Number.isFinite(start) && start >= 0 && start < maxSeconds &&
    (end === undefined || (Number.isFinite(end) && end > start && end <= maxSeconds)) &&
    Number.isFinite(rate) && rate >= MIN_PLAYBACK_RATE && rate <= MAX_PLAYBACK_RATE;

  function launch(mode: "practice" | "demo") {
    if (!valid) return;
    onStart({ mode, startSec: start, endSec: end, playbackRate: rate, mods: {
      allBreak: draft.allBreak, allEx: draft.allEx, slideHeads: draft.slideHeads, slideTracks: draft.slideTracks,
    } });
  }

  return <form className={styles.practice} onSubmit={event => { event.preventDefault(); launch("practice"); }}>
    <p>{m.play_run_unranked_note()}</p>
    <div className={styles.practiceTimes}>
      <label>{m.play_run_start_sec()}<input type="number" value={draft.start} min={0} max={maxSeconds} step="any" required
        onChange={event => update("start", event.currentTarget.value)} /></label>
      <label>{m.play_run_end_sec()}<input type="number" value={draft.end} min={0} max={maxSeconds} step="any"
        placeholder={m.play_run_end_auto()} onChange={event => update("end", event.currentTarget.value)} /></label>
      <label>{m.play_run_rate()}<input type="number" value={draft.rate} min={MIN_PLAYBACK_RATE} max={MAX_PLAYBACK_RATE} step="any" required
        onChange={event => update("rate", event.currentTarget.value)} /></label>
    </div>
    <fieldset className={styles.practiceMods}>
      <legend>{m.play_run_mods()}</legend>
      {([
        ["allBreak", m.play_run_all_break()], ["allEx", m.play_run_all_ex()],
        ["slideHeads", m.play_run_slide_heads()], ["slideTracks", m.play_run_slide_tracks()],
      ] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={draft[key]}
        onChange={event => update(key, event.currentTarget.checked)} />{label}</label>)}
    </fieldset>
    {!valid && <p role="status">{m.play_run_invalid()}</p>}
    <div className={styles.practiceActions}>
      <button type="submit" className={styles.launch} disabled={!valid}>{m.play_run_practice_start()}</button>
      <Button type="button" variant="outline" disabled={!valid} onClick={() => launch("demo")}>{m.play_run_demo_start()}</Button>
    </div>
  </form>;
}

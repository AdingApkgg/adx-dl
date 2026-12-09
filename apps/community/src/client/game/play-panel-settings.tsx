import { useId, useSyncExternalStore } from "react";
import { m } from "@/paraglide/messages.js";
import { padOf, pads } from "./wm/areas";
import { panelAvailability, type PanelSerial } from "./panel-serial";
import styles from "./play-panel-settings.module.css";

const layout = { cx: 100, cy: 100, radius: 82 };
const outlines = pads(layout).map(({ area, poly }) => ({ area, points: poly.join(" ") }));

export function PlayPanelSettings({ panel, panelButtons, onMappingChange }: {
  panel: PanelSerial;
  panelButtons: boolean;
  onMappingChange: (enabled: boolean) => void;
}) {
  const snapshot = useSyncExternalStore(panel.subscribe, panel.getSnapshot, panel.getSnapshot);
  const id = useId();
  const availability = panelAvailability();
  const { status, error } = snapshot;
  const held = new Set(snapshot.held.map(padOf));
  const supported = availability === "ready";
  const statusLabel = status === "on" ? m.play_panel_connected() : status === "connecting" ? m.play_panel_connecting()
    : status === "error" ? m.play_panel_needs_attention() : m.play_panel_off();
  const problem = availability === "insecure" ? m.play_panel_insecure() : availability === "unsupported" ? m.play_panel_unsupported()
    : error === "lost" ? m.play_panel_lost_settings() : error === "blocked" ? m.play_panel_blocked()
    : error === "open" ? m.play_panel_open_error() : null;

  return <div className={styles.grid}>
    <div className={styles.controls}>
      <div className={styles.connection}>
        <p role="status" className={styles.status} data-status={status}>{statusLabel}</p>
        {snapshot.label && <span className={styles.device}>{snapshot.label}</span>}
      </div>
      <p className={styles.hint} id={`${id}-connect`}>{m.play_panel_instructions()}</p>
      {problem && <p className={styles.problem} role={status === "error" ? "alert" : undefined}>{problem}</p>}
      <button className={styles.connect} type="button" disabled={!supported || status === "connecting"}
        aria-describedby={`${id}-connect`} onClick={() => { void (status === "on" ? panel.disconnect() : panel.connect()); }}>
        {status === "on" ? m.play_panel_disconnect() : m.play_panel_connect()}
      </button>
      <label className={styles.mapping}>
        <span>{m.play_panel_a_buttons()}</span>
        <input type="checkbox" checked={panelButtons} aria-describedby={`${id}-mapping`}
          onChange={event => onMappingChange(event.currentTarget.checked)} />
      </label>
      <p className={styles.hint} id={`${id}-mapping`}>{m.play_panel_mapping_hint()}</p>
    </div>
    <figure className={styles.monitor} aria-labelledby={`${id}-monitor`}>
      <figcaption id={`${id}-monitor`}>{m.play_panel_monitor()}</figcaption>
      <svg viewBox="0 0 200 200" className={styles.sensorMap} aria-hidden="true">
        <circle cx={100} cy={100} r={95} className={styles.rim} />
        {outlines.map(({ area, points }) => <polygon key={area} points={points} data-held={held.has(area)} />)}
        <circle cx={100} cy={100} r={24} data-held={held.has("C")} />
      </svg>
      <p className={styles.held}>{held.size ? [...held].sort().join(" · ") : m.play_panel_no_input()}</p>
      <dl className={styles.metrics}>
        <div><dt>{m.play_panel_rate()}</dt><dd>{snapshot.rateHz} Hz</dd></div>
        <div><dt>{m.play_panel_frames()}</dt><dd>{snapshot.frames}</dd></div>
      </dl>
    </figure>
  </div>;
}

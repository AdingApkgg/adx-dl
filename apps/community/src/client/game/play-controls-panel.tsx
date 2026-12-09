import { type KeyboardEvent, useEffect, useId, useState } from "react";
import { m } from "@/paraglide/messages.js";
import { MAX_GAMEPAD_BUTTON, normalizePlayControls, parseRingKey, type PlayControlsOptions, RING_SIZE } from "./play-controls";
import { type GamepadAccess, readGamepads } from "./wm/gamepad";
import styles from "./play-controls-panel.module.css";

export type PlayControlsPanelProps = {
  options: PlayControlsOptions;
  onChange: (options: PlayControlsOptions) => void;
};

type VisibleGamepad = { index: number; name: string; buttons: number };
type GamepadDevices = { status: GamepadAccess["status"] | "checking"; devices: VisibleGamepad[] };

function useGamepadDevices(): GamepadDevices {
  const [snapshot, setSnapshot] = useState<GamepadDevices>({ status: "checking", devices: [] });
  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return;
      const { status, pads } = readGamepads(window.navigator);
      const devices: VisibleGamepad[] = [];
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (pad?.connected) devices.push({ index: pad.index, name: pad.id.trim(), buttons: pad.buttons.length });
      }
      devices.sort((a, b) => a.index - b.index);
      setSnapshot(previous => status === previous.status && devices.length === previous.devices.length
        && devices.every((device, i) => {
          const other = previous.devices[i];
          return device.index === other.index && device.name === other.name && device.buttons === other.buttons;
        }) ? previous : { status, devices });
    };
    refresh();
    window.addEventListener("gamepadconnected", refresh);
    window.addEventListener("gamepaddisconnected", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    // Some browsers only expose a pad after a controller gesture; don't rely on connection events alone.
    const timer = window.setInterval(refresh, 500);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("gamepadconnected", refresh);
      window.removeEventListener("gamepaddisconnected", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return snapshot;
}

function deviceStatus(status: GamepadDevices["status"]): string {
  switch (status) {
    case "waiting": return m.play_controls_gamepad_waiting();
    case "ready": return m.play_controls_gamepad_ready();
    case "unsupported": return m.play_controls_gamepad_unsupported();
    case "blocked": return m.play_controls_gamepad_blocked();
    case "checking": return "";
  }
}

function withBinding<T>(map: readonly T[], index: number, value: T): T[] {
  return map.map((current, i) => i === index ? value : current);
}

/** Local controls editor; its owner persists changes and decides when to apply them. */
export function PlayControlsPanel({ options, onChange }: PlayControlsPanelProps) {
  const id = useId();
  const [capture, setCapture] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const values = normalizePlayControls(options);
  const { status, devices } = useGamepadDevices();
  const selected = devices.find(device => device.index === values.gamepadIndex);
  const missingSlot = values.gamepadIndex !== null && !selected
    ? m.play_controls_gamepad_missing({ slot: values.gamepadIndex }) : null;
  const visibleButtonCount = values.gamepadIndex === null
    ? Math.max(0, ...devices.map(device => device.buttons)) : (selected?.buttons ?? 0);
  const buttonIndices = Array.from({ length: Math.min(visibleButtonCount || RING_SIZE, MAX_GAMEPAD_BUTTON + 1) }, (_, i) => i);
  const cancelCapture = () => { setCapture(null); setNotice(""); };
  const captureKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (capture !== index || event.key === "Tab" || event.code === "Tab") return;
    if (event.key === "Escape" || event.code === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelCapture();
      return;
    }
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const code = parseRingKey(event.code);
    if (code === null) {
      setNotice(m.play_controls_invalid_key());
      return;
    }
    const duplicate = values.keyboardMap.indexOf(code);
    if (duplicate !== -1 && duplicate !== index) {
      setNotice(m.play_controls_duplicate_key({ lane: duplicate + 1 }));
      return;
    }
    onChange({ ...values, keyboardMap: withBinding(values.keyboardMap, index, code) });
    setCapture(null);
    setNotice(m.play_controls_binding({ lane: index + 1, binding: code }));
  };

  return <div className={styles.controls}>
    <fieldset className={styles.group}>
      <legend>{m.play_controls_keyboard()}</legend>
      <label className={styles.toggle}>
        <input type="checkbox" checked={values.keyboardEnabled} aria-describedby={`${id}-keyboard-hint`}
          onChange={event => onChange({ ...values, keyboardEnabled: event.currentTarget.checked })} />
        {m.play_controls_keyboard_enable()}
      </label>
      <p id={`${id}-keyboard-hint`} className={styles.hint}>{m.play_controls_keyboard_hint()}</p>
      <div className={styles.bindings}>
        {values.keyboardMap.map((code, index) => {
          const lane = index + 1;
          const listening = capture === index;
          return <div className={styles.keyBinding} key={lane}>
            <button className={styles.bind} type="button" aria-pressed={listening}
              aria-describedby={listening ? `${id}-capture` : undefined} onKeyDown={event => captureKey(event, index)}
              onBlur={() => { if (listening) cancelCapture(); }}
              onClick={event => {
                if (listening) cancelCapture();
                else {
                  // Safari does not necessarily focus buttons on pointer click.
                  event.currentTarget.focus();
                  setCapture(index);
                  setNotice("");
                }
              }}>
              {m.play_controls_binding({ lane, binding: code ?? m.play_controls_unassigned() })}
            </button>
            <button className={styles.clear} type="button" aria-label={m.play_controls_clear_key({ lane })}
              aria-disabled={code === null} onClick={() => {
                if (code === null) return;
                onChange({ ...values, keyboardMap: withBinding(values.keyboardMap, index, null) });
                setNotice(m.play_controls_binding({ lane, binding: m.play_controls_unassigned() }));
              }}><span aria-hidden="true">×</span></button>
          </div>;
        })}
      </div>
      <p id={`${id}-capture`} className={styles.notice} role="status">
        {notice || (capture !== null && m.play_controls_capture({ lane: capture + 1 }))}
      </p>
    </fieldset>
    <fieldset className={styles.group}>
      <legend>{m.play_controls_gamepad()}</legend>
      <label className={styles.toggle}>
        <input type="checkbox" checked={values.gamepadEnabled}
          onChange={event => onChange({ ...values, gamepadEnabled: event.currentTarget.checked })} />
        {m.play_controls_gamepad_enable()}
      </label>
      <p className={styles.hint} role="status">{status === "ready" && missingSlot ? missingSlot : deviceStatus(status)}</p>
      <div className={styles.device}>
        <label htmlFor={`${id}-device`}>{m.play_controls_gamepad_device()}</label>
        <select className={styles.select} id={`${id}-device`} value={values.gamepadIndex ?? ""}
          aria-describedby={`${id}-device-hint`} onChange={event => {
            const device = devices.find(pad => String(pad.index) === event.currentTarget.value);
            onChange({ ...values, gamepadIndex: device?.index ?? null });
          }}>
          <option value="">{m.play_controls_gamepad_any()}</option>
          {missingSlot !== null && <option value={values.gamepadIndex ?? ""} disabled>{missingSlot}</option>}
          {devices.map(device => <option key={device.index} value={device.index}>
            {m.play_controls_gamepad_slot({ slot: device.index, name: device.name || m.play_controls_gamepad_unnamed() })}
          </option>)}
        </select>
        <p id={`${id}-device-hint`} className={styles.hint}>{m.play_controls_gamepad_device_hint()}</p>
      </div>
      <p id={`${id}-gamepad-hint`} className={styles.hint}>{m.play_controls_gamepad_hint()}</p>
      <div className={styles.bindings}>
        {values.gamepadMap.map((button, index) => {
          const lane = index + 1;
          return <div className={styles.padBinding} key={lane}>
            <label htmlFor={`${id}-lane-${lane}`}>{m.play_controls_lane({ lane })}</label>
            <select className={styles.select} id={`${id}-lane-${lane}`} value={button ?? ""} aria-describedby={`${id}-gamepad-hint`}
              onChange={event => {
                const value = event.currentTarget.value;
                const next = buttonIndices.find(candidate => String(candidate) === value);
                if (next !== undefined && values.gamepadMap.some((candidate, i) => candidate === next && i !== index)) return;
                onChange({ ...values, gamepadMap: withBinding(values.gamepadMap, index, next ?? null) });
              }}>
              <option value="">{m.play_controls_unassigned()}</option>
              {buttonIndices.map(candidate => <option key={candidate} value={candidate}
                disabled={candidate !== button && values.gamepadMap.includes(candidate)}>
                {m.play_controls_gamepad_button({ button: candidate })}
              </option>)}
              {button !== null && !buttonIndices.includes(button) && <option value={button} disabled>
                {m.play_controls_gamepad_button({ button })}
              </option>}
            </select>
          </div>;
        })}
      </div>
    </fieldset>
  </div>;
}

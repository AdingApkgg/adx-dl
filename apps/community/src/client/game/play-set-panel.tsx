import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { publicDifficultyName } from "@/client/components/public-chart-card";
import { Button } from "@/client/components/ui/button";
import { Select } from "@/client/components/ui/form-controls";
import { getBrowserApi } from "@/client/lib/browser";
import { publicChartsApi } from "@/client/queries/public-charts";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import { isCurrentPlaySetItem } from "./play-catalog-data";
import {
  formatPlaySetUnits, isPlaySetItem, MAX_PLAY_SET_ITEMS, MIN_PLAY_SET_ITEMS, pendingPlaySetItem, playSetHref,
  type PlaySetAction, type PlaySetItem, type PlaySetMode, playSetScopeKey, type PlaySetState, playSetSummary, samePlaySetScope,
} from "./play-set";
import { commitPlaySet, usePlaySet } from "./play-set-session";
import styles from "./play-set.module.css";

type PanelProps = {
  actorId: string | null;
  current?: PlaySetItem | null;
  disabled?: boolean;
  /** Close the result view before Next/Resume, including same-route difficulty changes. */
  onOpenRound?: () => void;
};
type PanelError = "stale" | "request" | "storage";
const errorCopy = {
  stale: m.play_set_stale_song,
  request: m.play_set_check_failed,
  storage: m.play_set_storage_error,
};

export function PlaySetPanel(props: PanelProps) {
  // Keep local request/feedback state separate when the viewer changes in place.
  return <SetPanel key={JSON.stringify(props.actorId)} {...props} />;
}

function SetPanel({ actorId, current, disabled = false, onOpenRound }: PanelProps) {
  const id = useId();
  const navigate = useNavigate();
  const location = useLocation();
  const draft = usePlaySet(actorId);
  const request = useRef<AbortController | null>(null);
  const [mode, setMode] = useState<PlaySetMode>("total");
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<PanelError | null>(null);
  useEffect(() => {
    // React Router can keep the lobby instance on query-only navigation.
    setOpening(false);
    setError(null);
    return () => { request.current?.abort(); request.current = null; };
  }, [location.key]);

  function edit(action: PlaySetAction) {
    const outcome = commitPlaySet(actorId, action);
    setError(outcome.status === "unavailable" ? "storage" : null);
    return outcome;
  }

  async function openRound(state: PlaySetState) {
    const item = pendingPlaySetItem(state);
    const { challenge } = state;
    if (disabled || request.current || !item || !challenge) return;
    const controller = new AbortController();
    request.current = controller;
    setOpening(true);
    setError(null);
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
      const chart = await publicChartsApi(getBrowserApi()).get(item.chartId, signal);
      signal.throwIfAborted();
      if (!isCurrentPlaySetItem(chart, item)) { setError("stale"); return; }
      const index = challenge.rounds.length;
      const armed = edit({ type: "arm", id: challenge.id, index });
      if (armed.status === "unavailable") return;
      // Cancel or another scene could have changed the queue while the published version was checked.
      if (armed.state.challenge?.id !== challenge.id || armed.state.challenge.rounds.length !== index || !armed.state.challenge.armed) return;
      onOpenRound?.();
      if (!samePlaySetScope(current, item)) void navigate(localizeHref(playSetHref(item)));
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof ApiError && [404, 410].includes(cause.status) ? "stale" : "request");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setOpening(false);
      }
    }
  }

  function start() {
    if (disabled || request.current) return;
    const outcome = edit({ type: "start", id: crypto.randomUUID(), mode });
    if (outcome.status === "saved") void openRound(outcome.state);
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    setOpening(false);
    edit({ type: "cancel" });
  }

  const state = draft.status === "ready" ? draft.state : null;
  const challenge = state?.challenge;
  const item = state ? pendingPlaySetItem(state) : undefined;
  const summary = state ? playSetSummary(state) : null;
  const queue = state?.queue ?? [];
  const playableCurrent = isPlaySetItem(current) ? current : null;
  const currentQueued = queue.some(entry => samePlaySetScope(entry, playableCurrent));
  const onRound = challenge?.armed && samePlaySetScope(current, item);

  return <section aria-labelledby={`${id}-title`} className={styles.section}>
    <header>
      <h2 id={`${id}-title`}>{m.play_set_title()}</h2>
      <p className={styles.description}>{m.play_set_unofficial()}</p>
    </header>
    {draft.status === "loading" && <p role="status">{m.play_catalog_loading()}</p>}
    {(draft.status === "unavailable" || error === "storage") && <p role="alert">{m.play_set_storage_error()}</p>}
    {draft.status === "ready" && draft.corrupted && <p role="status">{m.play_set_bad_draft()}</p>}
    {error && error !== "storage" && <p role="alert">{errorCopy[error]()}</p>}
    {state && summary && <>
      {queue.length ? <ol className={styles.queue}>
        {queue.map((entry, index) => {
          const label = [entry.title, publicDifficultyName(entry.difficulty)].join(" · ");
          const round = challenge?.rounds[index];
          return <li key={playSetScopeKey(entry)} aria-current={entry === item ? "step" : undefined}>
            <div className={styles.row}>
              <div className={`${styles.rowText}${entry === item ? ` ${styles.pending}` : ""}`}>
                <span>{label}</span>
                {round && <span className={styles.score}> · {formatPlaySetUnits(round.achievementUnits)}% · {round.clear ? m.play_set_song_clear() : m.play_set_song_failed()}</span>}
              </div>
              {!challenge && <div className={styles.actions}>
                <Button type="button" size="sm" variant="outline" disabled={disabled || index === 0}
                  aria-label={m.play_set_move_up_song({ song: label })}
                  onClick={() => edit({ type: "move", index, by: -1 })}>{m.play_set_move_up()}</Button>
                <Button type="button" size="sm" variant="outline" disabled={disabled || index === queue.length - 1}
                  aria-label={m.play_set_move_down_song({ song: label })}
                  onClick={() => edit({ type: "move", index, by: 1 })}>{m.play_set_move_down()}</Button>
                <Button type="button" size="sm" variant="outline" disabled={disabled} aria-label={m.play_set_remove_song({ song: label })}
                  onClick={() => edit({ type: "remove", index })}>{m.play_set_remove()}</Button>
              </div>}
            </div>
          </li>;
        })}
      </ol> : <p>{m.play_set_empty({ min: String(MIN_PLAY_SET_ITEMS), max: String(MAX_PLAY_SET_ITEMS) })}</p>}
      {challenge ? <>
        <div className={styles.status} role="status" aria-atomic="true">
          <strong>{challenge.mode === "total" ? m.play_set_mode_total() : m.play_set_mode_dan()}</strong>
          <span className={styles.score}>{m.play_set_total({ value: summary.total.toFixed(4), completed: String(summary.completed), count: String(queue.length) })}</span>
          {summary.status === "complete" && <strong>{m.play_set_completed()}</strong>}
          {summary.status === "passed" && <strong>{m.play_set_dan_passed()}</strong>}
          {summary.status === "failed" && <strong>{m.play_set_dan_failed()}</strong>}
        </div>
        {item && <p>{opening ? m.play_set_checking() : onRound ? m.play_set_ready() : m.play_set_round_waiting()}</p>}
        <div className={styles.actions}>
          {item && !onRound && <Button type="button" disabled={disabled || opening} onClick={() => void openRound(state)}>
            {challenge.armed || summary.completed === 0 ? m.play_set_resume() : m.play_set_next()}
          </Button>}
          <Button type="button" variant="outline" disabled={disabled} onClick={cancel}>
            {item ? m.play_set_cancel() : m.play_set_edit_again()}
          </Button>
        </div>
        <p className={styles.description}>{m.play_set_cancel_scope()}</p>
      </> : <>
        <div className={styles.actions}>
          {playableCurrent && <Button type="button" variant="outline" disabled={disabled || currentQueued || queue.length >= MAX_PLAY_SET_ITEMS}
            onClick={() => edit({ type: "add", item: playableCurrent })}>{currentQueued ? m.play_set_added() : m.play_set_add_current()}</Button>}
          {queue.length > 0 && <Button type="button" variant="outline" disabled={disabled} onClick={() => edit({ type: "clear" })}>{m.play_set_clear_queue()}</Button>}
          <Button asChild variant="ghost"><Link to={localizeHref("/play")}>{m.play_catalog_title()}</Link></Button>
        </div>
        <div className={styles.form}>
          <label className={styles.field}>{m.play_set_mode()}
            <Select value={mode} disabled={disabled} onChange={event => setMode(event.currentTarget.value === "dan" ? "dan" : "total")}>
              <option value="total">{m.play_set_mode_total()}</option><option value="dan">{m.play_set_mode_dan()}</option>
            </Select>
          </label>
          <Button type="button" disabled={disabled || queue.length < MIN_PLAY_SET_ITEMS} onClick={start}>{m.play_set_start()}</Button>
        </div>
        <p className={styles.description}>{mode === "dan" ? m.play_set_dan_rule() : m.play_set_total_rule()}</p>
      </>}
    </>}
  </section>;
}

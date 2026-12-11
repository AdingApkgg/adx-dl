import { type ReactNode, type RefObject, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/client/components/ui/button";
import { CircleAlertIcon, Music2Icon, PauseIcon, PlayIcon, RotateCcwIcon } from "@/client/components/ui/icons";
import { m } from "@/paraglide/messages.js";
import type { PanelSerial } from "./panel-serial";
import type { PlayAppearance } from "./play-appearance-storage";
import type { PlayControlsOptions } from "./play-controls";
import { type PlayMedia, PlayMediaControls, type PlayRecordingAudio } from "./play-media";
import type { PublicPlayLoad } from "./play-public-load";
import type { PlayRunOptions } from "./play-run-options";
import type { PlaySettings } from "./play-storage";
import { createWmPlayer, type Player, type PlayIdentity, type PlayLive, type PlayResult } from "./wm-player";
import overlays from "./play-overlays.module.css";
import styles from "./play.module.css";

type Phase = "loading" | "ready" | "starting" | "playing" | "paused" | "error";
const initialLive = { combo: 0, achievement: 100, progress: 0, countdown: 0 };

const subscribeNothing = () => () => {};
const noPanelError = () => false;

export type PlayMediaSource = { canvas: HTMLCanvasElement; audio(): PlayRecordingAudio };

export function PlayBoard({ identity, difficultyLabel, settings, hasCover, cover, panel, runOptions, assets, publicLoad, videoSrc, inputOptions, appearance, cabinetLights, media, mediaSource, onQuit, onFinish, onRestart }: {
  identity: PlayIdentity;
  difficultyLabel?: string;
  settings: PlaySettings;
  hasCover: boolean;
  cover?: ReactNode;
  panel?: PanelSerial;
  runOptions?: PlayRunOptions;
  assets?: { maidata: Blob; audio: Blob; cover?: string; video?: string };
  publicLoad?: PublicPlayLoad;
  videoSrc?: string;
  inputOptions?: PlayControlsOptions;
  appearance?: PlayAppearance;
  cabinetLights?: boolean;
  media?: PlayMedia;
  mediaSource?: RefObject<PlayMediaSource | null>;
  onQuit(): void;
  onFinish(result: PlayResult): void;
  /** Replace this board with a fresh run; do not resume or submit the paused one. */
  onRestart?: () => void;
}) {
  const stateId = useId();
  const practiceId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const player = useRef<Player | null>(null);
  const finish = useRef(onFinish);
  const [phase, setPhase] = useState<Phase>("loading");
  const [live, setLive] = useState<PlayLive>(initialLive);
  const panelLost = useSyncExternalStore(panel?.subscribe ?? subscribeNothing,
    () => panel?.getSnapshot().error === "lost", noPanelError);

  useEffect(() => { finish.current = onFinish; }, [onFinish]);
  useEffect(() => {
    const field = canvas.current;
    if (!field) return;
    let active = true;
    let instance: Player | undefined;
    // Strict Mode's trial mount must leave the gesture's one-shot preload for the real player.
    queueMicrotask(() => {
      if (!active) return;
      try {
        const current = createWmPlayer({ canvas: field, identity, settings, hasCover, panel, panelButtons: settings.panelButtons, run: runOptions, assets, publicLoad, videoSrc, inputOptions, appearance, cabinetLights,
          onLive: setLive,
          onPause: () => setPhase("paused"),
          onFinish: result => finish.current(result),
          onError: () => setPhase("error"),
        });
        instance = current;
        player.current = current;
        if (mediaSource) mediaSource.current = { canvas: field, audio: () => current.getRecordingAudio?.() ?? null };
        void current.ready.then(() => { if (active) setPhase("ready"); }).catch(() => {
          current.dispose();
          if (active) setPhase("error");
        });
      } catch (error) {
        publicLoad?.abort(error);
        setPhase("error");
      }
    });
    return () => {
      active = false;
      player.current = null;
      if (mediaSource) mediaSource.current = null;
      instance?.dispose();
    };
  }, [identity, settings, hasCover, panel, runOptions, assets, publicLoad, videoSrc, inputOptions, appearance, cabinetLights, mediaSource]);
  useEffect(() => {
    if (phase === "ready" || phase === "paused" || phase === "error") action.current?.focus();
  }, [phase]);

  async function start(resume: boolean) {
    const instance = player.current;
    if (!instance) return;
    setPhase("starting");
    canvas.current?.focus({ preventScroll: true });
    try {
      await (resume ? instance.resume() : instance.start());
      if (player.current === instance) setPhase(current => current === "starting" ? "playing" : current);
    } catch {
      instance.dispose();
      if (player.current === instance) setPhase("error");
    }
  }

  const playing = phase === "playing";
  const paused = phase === "paused";
  const ready = phase === "ready";
  const title = identity.title || m.play_history_untitled();

  return <section className={styles.game}>
    <header className={styles.hud}>
      {/* Keep the HUD footprint while the overlay takes over song identity. */}
      <div className={styles.identity} aria-hidden={!playing}>
        <p className={styles.boardTitle} title={playing ? title : undefined}>{playing ? title : "\u00a0"}</p>
        {difficultyLabel && <p className={styles.difficulty}>{playing ? difficultyLabel : "\u00a0"}</p>}
      </div>
      <dl className={styles.liveStats}>
        <div className={styles.liveAchievement}><dt>{m.play_scores_achievement()}</dt><dd>{live.achievement.toFixed(4)}%</dd></div>
        <div className={styles.liveCombo}><dt>{m.play_combo()}</dt><dd>{live.combo}</dd></div>
      </dl>
      <Button className={styles.pause} size="sm" variant="outline" type="button" onClick={() => player.current?.pause()} disabled={!playing}>
        <PauseIcon aria-hidden="true" />{m.play_pause()}
      </Button>
    </header>
    <progress className={styles.progress} value={live.progress} max={1} aria-label={m.play_progress()} />
    <div className={styles.field}>
      <div className={styles.arena}>
        <canvas ref={canvas} tabIndex={-1} aria-label={m.play_field()} />
        {playing && live.countdown > 0 && <div className={styles.countdown} aria-hidden="true">{live.countdown}</div>}
      </div>
    </div>
    {!playing && <div className={overlays.veil}>
      <section className={overlays.panel} data-phase={phase} aria-labelledby={stateId}>
        <header className={overlays.song}>
          <div className={overlays.jacket} aria-hidden="true">
            {cover ?? <Music2Icon />}
          </div>
          <div className={overlays.songText}>
            <p id={stateId} className={overlays.state}
              role={phase === "error" ? "alert" : ready || paused ? undefined : "status"}>
              {paused ? <PauseIcon aria-hidden="true" /> : <span aria-hidden="true" />}
              {ready ? m.play_ready() : paused ? m.play_paused() : phase === "error" ? m.play_load_error()
                : phase === "starting" ? m.play_starting() : m.play_loading()}
            </p>
            <h2>{title}</h2>
            {difficultyLabel && <p className={overlays.difficulty}>{difficultyLabel}</p>}
          </div>
        </header>
        {paused && <p className={overlays.practice} id={practiceId}>
          <CircleAlertIcon aria-hidden="true" />
          <span>{panelLost && <><strong>{m.play_panel_lost_play()}</strong><br /></>}{m.play_pause_rule()}</span>
        </p>}
        <div className={overlays.actions}>
          {(ready || paused) && <button className={overlays.primary} ref={action} type="button"
            aria-describedby={paused ? practiceId : undefined} onClick={() => void start(paused)}>
            <PlayIcon aria-hidden="true" />{paused ? m.play_resume() : m.play_start()}
          </button>}
          {paused && onRestart && <Button className={styles.secondary} variant="outline" type="button" onClick={onRestart}>
            <RotateCcwIcon aria-hidden="true" />{m.play_restart()}
          </Button>}
          <Button className={styles.secondary} ref={phase === "error" ? action : undefined}
            variant="outline" type="button" onClick={onQuit}>{paused ? m.play_abandon() : m.play_back_lobby()}</Button>
        </div>
        {ready && <p className={overlays.controls}>{m.play_controls()}</p>}
        {ready && media && <details className={styles.mediaTools}><summary>{m.play_media_title()}</summary><PlayMediaControls media={media} /></details>}
      </section>
    </div>}
  </section>;
}

import { lazy, useEffect, useLayoutEffect, useRef, useState } from "react";
import { data, Link, redirect, type ShouldRevalidateFunctionArgs, useLocation, useNavigate, useSearchParams } from "react-router";
import { Button } from "@/client/components/ui/button";
import { ArrowLeftIcon, CheckIcon, HistoryIcon, PlayIcon, SettingsIcon, TrophyIcon } from "@/client/components/ui/icons";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ApiError } from "@/shared/api-client";
import type { PublicChartDto } from "@/shared/charts";
import { CURRENT_PLAY_SCORE_RULE, LEGACY_PLAY_SCORE_RULE, type PlayScoreRule } from "@/shared/play-scores";
import { apiContext } from "@/shared/router-context";
import { publicDifficultyName, PublicCover } from "../components/public-chart-card";
import { PanelSerial } from "../game/panel-serial";
import deck from "../game/play-deck.module.css";
import { PlayAppearancePanel, usePlayAppearance } from "../game/play-appearance";
import type { PlayMediaSource } from "../game/play-board";
import { loadCabinetLights, saveCabinetLights } from "../game/play-cabinet";
import { applyPlayChartProfile, type PlayChartProfile, readPlayChartProfile, savePlayChartProfile } from "../game/play-chart-profile";
import { completePlay } from "../game/play-completion";
import { DEFAULT_PLAY_CONTROLS, loadPlayControls, savePlayControls } from "../game/play-controls";
import { PlayControlsPanel } from "../game/play-controls-panel";
import { PlayHistory } from "../game/play-history";
import { PlayMediaControls, usePlayMedia } from "../game/play-media";
import { PlayPracticePanel } from "../game/play-practice-panel";
import { type PublicPlayLoad, startPublicPlayLoad } from "../game/play-public-load";
import { PlayResultCard } from "../game/play-result";
import { resolvePlayDifficulty } from "../game/play-run";
import type { PlayRunOptions } from "../game/play-run-options";
import { PlayScoreBoard } from "../game/play-score-board";
import { PlaySetPanel } from "../game/play-set-panel";
import { capturePlaySetRound, type PlaySetTicket, recordPlaySetResult } from "../game/play-set-session";
import { PlaySettingsBackup } from "../game/play-settings-backup";
import { PlaySettingsPanel } from "../game/play-settings-panel";
import { PlayStage } from "../game/play-stage";
import { DEFAULT_PLAY_SETTINGS, loadPlaySettings, type PlayRecord, type PlaySettings, readBestPlayRecord, savePlaySettings } from "../game/play-storage";
import { PlayTuning } from "../game/play-tuning";
import { PlayViewer } from "../game/play-viewer";
import { useAccountPlayHistory } from "../game/use-account-play-history";
import { usePlayHistory } from "../game/use-play-history";
import type { PlayIdentity, PlayResult } from "../game/wm-player";
import { getBrowserApi } from "../lib/browser";
import { statsApi } from "../queries/community-stats";
import { publicChartsApi } from "../queries/public-charts";
import { publicHeaders } from "./public-charts";
import type { Route } from "./+types/public-chart-play";

let playBoardModule: Promise<{ default: typeof import("../game/play-board").PlayBoard }> | undefined;
function loadPlayBoard() {
  playBoardModule ??= import("../game/play-board").then(({ PlayBoard }) => ({ default: PlayBoard }));
  return playBoardModule;
}
const PlayBoard = lazy(loadPlayBoard);

export function headers() { return publicHeaders; }
export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${m.play_title()}${loaderData ? ` · ${loaderData.chart.title}` : ""} - ${m.site_name()}` }, { name: "robots", content: "noindex" }];
}
// Difficulty and settings are client-side views of the same loaded chart.
export function shouldRevalidate({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search) {
    const chartQuery = (url: URL) => {
      const params = new URLSearchParams(url.search);
      params.delete("view");
      params.delete("difficulty");
      return params.toString();
    };
    if (chartQuery(currentUrl) === chartQuery(nextUrl)) return false;
  }
  return defaultShouldRevalidate;
}

export async function loader({ context, params, request, url }: Route.LoaderArgs) {
  const id = "id" in params && typeof params.id === "string" ? params.id : null;
  if (!id) throw data(null, { status: 404, headers: publicHeaders });
  let chart: PublicChartDto;
  try { chart = await publicChartsApi(context.get(apiContext)).get(id, request.signal); }
  catch (error) { throw data(null, { status: error instanceof ApiError && error.status < 500 ? error.status : 503, headers: publicHeaders }); }
  if (id !== chart.publicId) {
    const path = url.pathname.replace(/\/charts\/[^/]+\/play\/?$/i, `/charts/${encodeURIComponent(chart.publicId)}/play`);
    return redirect(path + url.search, { status: 302, headers: publicHeaders });
  }
  return data({ chart }, { headers: publicHeaders });
}

export default function PublicChartPlay({ loaderData: { chart } }: Route.ComponentProps) {
  return <PlayViewer>{actorId => <PlayLobby key={JSON.stringify([chart.publicId, chart.versionId, actorId])}
    chart={chart} actorId={actorId} />}</PlayViewer>;
}

function PlayLobby({ chart, actorId }: { chart: PublicChartDto; actorId: string | null }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const difficulty = chart.summary.audio ? resolvePlayDifficulty(chart.summary.difficulties, params.get("difficulty")) : null;
  const settingsOpen = difficulty !== null && params.get("view") === "settings";
  const settingsHeading = useRef<HTMLHeadingElement>(null);
  const settingsEntry = useRef<HTMLButtonElement>(null);
  const wasSettingsOpen = useRef(false);
  const [settings, setSettings] = useState<PlaySettings>({ ...DEFAULT_PLAY_SETTINGS });
  const [controls, setControls] = useState(DEFAULT_PLAY_CONTROLS);
  const [cabinetLights, setCabinetLights] = useState(false);
  const [profile, setProfile] = useState<PlayChartProfile | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [handConsole] = useState(() => new PanelSerial());
  const [hydrated, setHydrated] = useState(false);
  const [settingsError, setSettingsError] = useState(false);
  const [panel, setPanel] = useState<"scores" | "history" | "practice" | null>(null);
  const [boardRule, setBoardRule] = useState<PlayScoreRule>(CURRENT_PLAY_SCORE_RULE);
  const launch = useRef<HTMLButtonElement>(null);
  const returnToLaunch = useRef(false);
  const [run, setRun] = useState<{ settings: PlaySettings; identity: PlayIdentity; load: PublicPlayLoad; previousBest?: number; options?: PlayRunOptions; ticket: PlaySetTicket | null } | null>(null);
  const activeLoad = useRef<PublicPlayLoad | null>(null);
  const appearance = usePlayAppearance();
  const [videoFile, setVideoFile] = useState<File>();
  const [videoSrc, setVideoSrc] = useState<string>();
  const [videoError, setVideoError] = useState(false);
  const mediaSource = useRef<PlayMediaSource | null>(null);
  const media = usePlayMedia({ enabled: run !== null, getCanvas: () => mediaSource.current?.canvas ?? null,
    getRecordingAudio: () => mediaSource.current?.audio() ?? null });
  const [previousOptions, setPreviousOptions] = useState<PlayRunOptions>();
  const [attempt, setAttempt] = useState(0);
  const [previousBest, setPreviousBest] = useState<number>();
  const [result, setResult] = useState<PlayResult | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saving" | "saved" | "error" | null>(null);
  const [localBest, setLocalBest] = useState<PlayRecord>();
  const scope = { chartId: chart.publicId, versionId: chart.versionId, difficulty };
  const versionScope = difficulty === null ? null : { ...scope, difficulty };
  const boardScope = versionScope && { ...versionScope, ruleVersion: CURRENT_PLAY_SCORE_RULE };
  const local = usePlayHistory(actorId === null);
  const account = useAccountPlayHistory(actorId, boardScope ?? { chartId: chart.publicId });
  const legacyBoardScope = versionScope && { ...versionScope, ruleVersion: LEGACY_PLAY_SCORE_RULE };
  const legacyBoardHistory = useAccountPlayHistory(
    panel === "scores" && boardRule === LEGACY_PLAY_SCORE_RULE && legacyBoardScope ? actorId : null,
    legacyBoardScope ?? { chartId: chart.publicId },
  );
  const panelHistory = useAccountPlayHistory(panel === "history" ? actorId : null, versionScope ?? { chartId: chart.publicId });
  const visibleHistory = actorId ? panelHistory : local;
  const history = actorId ? account : local;
  const best = actorId ? account.best : localBest;
  const rows = chart.summary.difficulties.filter(row => row.previewSupported).sort((a, b) => a.difficulty - b.difficulty);
  const selected = rows.find(row => row.difficulty === difficulty);
  const setItem = versionScope && { ...versionScope, title: chart.title };
  const difficultyLabel = selected ? [publicDifficultyName(selected.difficulty), selected.level].filter(Boolean).join(" · ") : undefined;
  const records = visibleHistory.records.filter(record => record.chartId === chart.publicId);
  useEffect(() => { setSettings(loadPlaySettings()); setControls(loadPlayControls()); setCabinetLights(loadCabinetLights()); setHydrated(true); }, []);
  useEffect(() => {
    setProfile(difficulty === null ? null : readPlayChartProfile(chart.publicId, chart.versionId, difficulty));
    setProfileError(false);
  }, [chart.publicId, chart.versionId, difficulty]);
  useEffect(() => {
    const url = videoFile && URL.createObjectURL(videoFile);
    setVideoSrc(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [videoFile]);
  useLayoutEffect(() => {
    const cancelLoad = () => { activeLoad.current?.abort(); };
    window.addEventListener("pagehide", cancelLoad);
    return () => {
      window.removeEventListener("pagehide", cancelLoad);
      cancelLoad();
    };
  }, []);
  useEffect(() => {
    const closePort = () => { void handConsole.disconnect(); };
    window.addEventListener("pagehide", closePort);
    return () => {
      window.removeEventListener("pagehide", closePort);
      closePort();
    };
  }, [handConsole]);
  useEffect(() => {
    if (actorId || difficulty === null || local.status !== "ready") return;
    let active = true;
    void readBestPlayRecord(chart.publicId, chart.versionId, difficulty, CURRENT_PLAY_SCORE_RULE).then(record => {
      if (active) setLocalBest(record);
    }).catch(() => { if (active) setLocalBest(undefined); });
    return () => { active = false; };
  }, [actorId, chart.publicId, chart.versionId, difficulty, local.status, local.records]);

  useEffect(() => {
    if (!run && !result && returnToLaunch.current) {
      returnToLaunch.current = false;
      launch.current?.focus();
    }
  }, [run, result]);

  useLayoutEffect(() => {
    if (settingsOpen) settingsHeading.current?.focus();
    else if (wasSettingsOpen.current) settingsEntry.current?.focus();
    wasSettingsOpen.current = settingsOpen;
  }, [settingsOpen]);

  function showSettings() {
    setPanel(null);
    const next = new URLSearchParams(params);
    next.set("view", "settings");
    setParams(next, { state: { fromPlaySetup: true } });
  }

  function closeSettings() {
    if (location.state?.fromPlaySetup === true) {
      void navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete("view");
    setParams(next, { replace: true });
  }

  function updateSettings(next: PlaySettings) {
    setSettings(next);
    setSettingsError(!savePlaySettings(next));
  }

  function closeLoad() {
    activeLoad.current?.abort();
    activeLoad.current = null;
  }

  function backToLobby() {
    closeLoad();
    returnToLaunch.current = true;
    setRun(null);
    setResult(null);
  }

  function readyRun(options?: PlayRunOptions) {
    if (!difficulty || !hydrated || activeLoad.current || saveStatus === "saving") return;
    setResult(null);
    setSaveStatus(null);
    setPanel(null);
    const identity = { chartId: chart.publicId, versionId: chart.versionId, difficulty, title: chart.title };
    const load = startPublicPlayLoad(identity);
    activeLoad.current = load;
    void loadPlayBoard().catch(load.abort);
    setRun({
      settings: applyPlayChartProfile(settings, readPlayChartProfile(chart.publicId, chart.versionId, difficulty)), identity, load,
      previousBest: best?.difficulty === difficulty ? best.achievement : undefined, options,
      ticket: options ? null : capturePlaySetRound(actorId, identity, "full-manual"),
    });
  }

  function restartRun() {
    if (!run || activeLoad.current !== run.load) return;
    const load = run.load.restart();
    activeLoad.current = load;
    media.stopRecording();
    media.closeMirror();
    setAttempt(current => current + 1);
    setRun({ ...run, load });
  }

  function saveComplete(value: PlayResult, retry = false) {
    if (value.interrupted) return;
    setSaveStatus("saving");
    const report = statsApi(getBrowserApi()).reportPlay;
    void completePlay(value, { report, save: history.save }, { retry })
      .then(() => setSaveStatus("saved"), () => setSaveStatus("error"));
  }

  function finish(value: PlayResult) {
    closeLoad();
    setPreviousBest(run?.previousBest);
    setPreviousOptions(run?.options);
    recordPlaySetResult(actorId, run?.ticket ?? null, value);
    setRun(null);
    setResult(value);
    saveComplete(value);
  }

  const actions = [
    ...(selected ? [
      { id: "practice" as const, label: m.play_run_options(), Icon: PlayIcon },
      { id: "scores" as const, label: m.play_scores_title(), Icon: TrophyIcon },
    ] : []),
    { id: "history" as const, label: m.play_chart_records(), Icon: HistoryIcon },
  ];

  return <main className={deck.page}>
    {!run && !settingsOpen && <nav aria-label={m.ui_content_navigation()} className={deck.nav}>
      <Link to={localizeHref(`/charts/${encodeURIComponent(chart.publicId)}`)}><ArrowLeftIcon aria-hidden="true" />{m.play_back_chart()}</Link>
      <Link to={localizeHref("/play")}><PlayIcon aria-hidden="true" />{m.play_catalog_title()}</Link>
      <Link to={localizeHref("/play/history")}><HistoryIcon aria-hidden="true" />{m.play_records_nav()}</Link>
    </nav>}
    {run ? <PlayStage onQuit={backToLobby}>
      <PlayBoard key={attempt} settings={run.settings} identity={run.identity} difficultyLabel={difficultyLabel}
        panel={handConsole} hasCover={chart.summary.hasCover} runOptions={run.options} publicLoad={run.load} media={media} mediaSource={mediaSource}
        appearance={appearance.appearance} inputOptions={controls} cabinetLights={cabinetLights} videoSrc={videoSrc}
        cover={chart.summary.hasCover ? <PublicCover chart={chart} /> : undefined}
        onRestart={restartRun} onQuit={backToLobby} onFinish={finish} />
    </PlayStage> : result ? <>
      <PlayResultCard result={result} saveStatus={saveStatus} account={Boolean(actorId)} difficultyLabel={difficultyLabel} previousBest={previousBest}
        cover={<PublicCover chart={chart} />} actions={<>
          <button className={deck.launch} type="button" disabled={saveStatus === "saving"} onClick={() => readyRun(previousOptions)}><PlayIcon aria-hidden="true" />{m.play_retry()}</button>
          <Button type="button" variant="outline" disabled={saveStatus === "saving"} onClick={backToLobby}>{m.play_back_lobby()}</Button>
          {saveStatus === "error" && <Button type="button" variant="outline" onClick={() => saveComplete(result, true)}>{m.play_retry_save()}</Button>}
        </>} />
      <PlayMediaControls media={media} />
      <PlaySetPanel actorId={actorId} current={setItem} disabled={saveStatus === "saving"} onOpenRound={backToLobby} />
      {boardScope && !result.interrupted && <details className={deck.resultBoard}>
        <summary><TrophyIcon aria-hidden="true" />{m.play_scores_title()}</summary>
        <PlayScoreBoard scope={boardScope} actorId={actorId} candidate={saveStatus === "saved" ? result.record : undefined} />
      </details>}
    </> : settingsOpen ? <section className={deck.settingsScene} aria-labelledby="play-settings-title">
      <header className={deck.settingsHeader}>
        <Button type="button" variant="outline" onClick={closeSettings}><ArrowLeftIcon aria-hidden="true" />{m.play_back_lobby()}</Button>
        <div>
          <p className={deck.kicker}>{chart.title}</p>
          <h1 id="play-settings-title" ref={settingsHeading} tabIndex={-1}>{m.play_settings_title()}</h1>
        </div>
      </header>
      {hydrated ? <PlaySettingsPanel settings={settings} panel={handConsole}
        previewCover={chart.summary.hasCover ? <PublicCover chart={chart} /> : undefined}
        onChange={updateSettings}
        tuning={difficulty !== null && <><PlayTuning settings={settings} profile={profile}
          onApplyOffset={offsetMs => updateSettings({ ...settings, offsetMs })}
          onProfileChange={next => {
            const saved = savePlayChartProfile(chart.publicId, chart.versionId, difficulty, next);
            setProfileError(!saved);
            if (saved) setProfile(next);
          }} />{profileError && <p role="alert">{m.play_tuning_storage_error()}</p>}</>}
        controls={<PlayControlsPanel options={controls} onChange={next => { setControls(next); setSettingsError(!savePlayControls(next)); }} />}
        appearance={<><PlayAppearancePanel {...appearance} />
          <label className={deck.cabinetLight}><input type="checkbox" checked={cabinetLights} onChange={event => {
            const enabled = event.currentTarget.checked;
            setCabinetLights(enabled);
            setSettingsError(!saveCabinetLights(enabled));
          }} />{m.play_cabinet_lights()}</label>
          <fieldset className={deck.localVideo}>
            <legend>{m.play_video_title()}</legend>
            <label>{m.play_video_pick()} <input type="file" accept="video/mp4,video/webm,.mp4,.webm" onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              const valid = /\.(mp4|webm)$/i.test(file.name) && file.size > 0 && file.size <= 64 * 1024 * 1024;
              setVideoError(!valid);
              if (valid) setVideoFile(file);
            }} /></label>
            <p>{m.play_video_local()}</p>
            {videoFile && <div><bdi>{videoFile.name}</bdi> <Button type="button" variant="outline" size="sm"
              onClick={() => { setVideoFile(undefined); setVideoError(false); }}>{m.play_video_remove()}</Button></div>}
            {videoError && <p role="alert">{m.play_video_error()}</p>}
          </fieldset>
        </>}
        backup={<PlaySettingsBackup actorId={actorId} settings={settings} onRestore={updateSettings} />} />
        : <p role="status">{m.play_loading()}</p>}
      {settingsError && <p role="alert">{m.play_settings_error()}</p>}
    </section> : <>
      <section className={deck.hero} data-difficulty={difficulty ?? undefined} aria-labelledby="play-song-title">
        <div className={deck.disc} aria-hidden="true">
          <div className={deck.jacket}><PublicCover chart={chart} priority /></div>
        </div>
        <div className={deck.song}>
          <header className={deck.songHeading}>
            <p className={deck.kicker}>{m.play_title()}</p>
            <h1 id="play-song-title">{chart.title}</h1>
            {chart.artist && <p className={deck.artist}>{chart.artist}</p>}
          </header>
          {selected ? <>
            <fieldset className={deck.select}>
              <legend>{m.play_choose()}</legend>
              <div className={deck.difficulties}>
                {rows.map(row => <label key={row.difficulty} className={deck.level} data-difficulty={row.difficulty}>
                  <input type="radio" name="play-difficulty" value={row.difficulty} checked={row.difficulty === difficulty}
                    onChange={() => {
                      const next = new URLSearchParams(params);
                      next.set("difficulty", String(row.difficulty));
                      setParams(next, { replace: true, preventScrollReset: true });
                    }} />
                  <span className={deck.levelFace}>
                    <span className={deck.levelName}>{publicDifficultyName(row.difficulty)}</span>
                    <strong>{row.level || "—"}</strong>
                    <CheckIcon aria-hidden="true" className={deck.selectedMark} />
                  </span>
                </label>)}
              </div>
            </fieldset>
            <div className={deck.startRow}>
              <button ref={launch} className={deck.launch} type="button" disabled={!hydrated} onClick={() => readyRun()}>
                <PlayIcon aria-hidden="true" />{m.play_prepare()}
              </button>
              {best?.difficulty === difficulty && <p className={deck.personalBest}>
                {actorId ? m.play_account_best({ value: best.achievement.toFixed(4) }) : m.play_best({ value: best.achievement.toFixed(4) })}
              </p>}
            </div>
            <p className={deck.storage}>{actorId ? m.play_account_next_run() : m.play_device_next_run()}</p>
          </> : <p role="status" className={deck.storage}>{m.play_unavailable()}</p>}
        </div>
      </section>
      <div className={deck.tools}>
        <div className={deck.toolsBar}>
          {selected && <button ref={settingsEntry} type="button" onClick={showSettings}><SettingsIcon aria-hidden="true" />{m.play_settings_title()}</button>}
          {actions.map(({ id, label, Icon }) => <button key={id} type="button" aria-expanded={panel === id} aria-controls="play-tool-panel"
            onClick={() => setPanel(current => current === id ? null : id)}><Icon aria-hidden="true" />{label}</button>)}
        </div>
        <div id="play-tool-panel" className={deck.panel} hidden={panel === null}>
          {panel === "practice" && versionScope && <PlayPracticePanel scope={JSON.stringify(versionScope)} onStart={readyRun} />}
          {panel === "scores" && versionScope && <>
            <label>{m.play_score_rule_label()} <select value={boardRule} onChange={event => setBoardRule(event.currentTarget.value === LEGACY_PLAY_SCORE_RULE ? LEGACY_PLAY_SCORE_RULE : CURRENT_PLAY_SCORE_RULE)}>
              <option value={CURRENT_PLAY_SCORE_RULE}>{m.play_score_rule_current()}</option>
              <option value={LEGACY_PLAY_SCORE_RULE}>{m.play_score_rule_legacy()}</option>
            </select></label>
            <PlayScoreBoard key={`${versionScope.difficulty}:${boardRule}`} scope={{ ...versionScope, ruleVersion: boardRule }} actorId={actorId}
              candidate={boardRule === CURRENT_PLAY_SCORE_RULE ? account.best : legacyBoardHistory.best} personalBest />
          </>}
          {panel === "history" && (visibleHistory.status === "loading" ? <p role="status">{actorId ? m.play_account_loading() : m.play_history_loading()}</p>
            : visibleHistory.status === "error" ? <p role="alert">{actorId ? m.play_account_read_error() : m.play_history_error()}</p>
            : <PlayHistory records={records} onDelete={visibleHistory.remove} account={Boolean(actorId)} />)}
        </div>
      </div>
      <PlaySetPanel actorId={actorId} current={setItem} />
      {selected && <p className={deck.controlHint}>{m.play_controls()} {m.play_pause_rule()}</p>}
    </>}
  </main>;
}

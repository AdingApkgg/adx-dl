import { lazy, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { publicDifficultyName } from "@/client/components/public-chart-card";
import { Button } from "@/client/components/ui/button";
import { loadPlayAppearance, type PlayAppearance } from "@/client/game/play-appearance-storage";
import type { PlayMediaSource } from "@/client/game/play-board";
import { loadCabinetLights } from "@/client/game/play-cabinet";
import { loadPlayControls, type PlayControlsOptions } from "@/client/game/play-controls";
import deck from "@/client/game/play-deck.module.css";
import { PlayLocalLibrary, type PlayLocalSelection } from "@/client/game/play-local-library";
import { PlayMediaControls, usePlayMedia } from "@/client/game/play-media";
import { PlayResultCard } from "@/client/game/play-result";
import type { PlayRunOptions } from "@/client/game/play-run-options";
import { PlayStage } from "@/client/game/play-stage";
import { loadPlaySettings, type PlaySettings } from "@/client/game/play-storage";
import type { PlayResult } from "@/client/game/wm-player";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";

const PlayBoard = lazy(() => import("@/client/game/play-board").then(({ PlayBoard }) => ({ default: PlayBoard })));
const localRun = { mode: "practice" } satisfies PlayRunOptions;

export function meta() {
  return [{ title: `${m.play_local_title()} - ${m.site_name()}` }, { name: "robots", content: "noindex" }];
}

export default function PlayLocalRoute() {
  const [selected, setSelected] = useState<LocalSetup | null>(null);
  return <main className={deck.page}>
    <nav className={deck.nav} aria-label={m.ui_content_navigation()}>
      <Link to={localizeHref("/play")}>{m.play_catalog_title()}</Link>
      <Link to={localizeHref("/play/history")}>{m.play_records_nav()}</Link>
    </nav>
    <div hidden={selected !== null}>
      <PlayLocalLibrary onSelect={song => setSelected({ song, settings: loadPlaySettings(),
        controls: loadPlayControls(), appearance: loadPlayAppearance(), cabinetLights: loadCabinetLights() })} />
    </div>
    {selected && <LocalRun {...selected} onQuit={() => setSelected(null)} />}
  </main>;
}

type LocalSetup = { song: PlayLocalSelection; settings: PlaySettings; controls: PlayControlsOptions; appearance: PlayAppearance; cabinetLights: boolean };

function LocalRun({ song, settings, controls, appearance, cabinetLights, onQuit }: LocalSetup & { onQuit(): void }) {
  const [result, setResult] = useState<PlayResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [assets, setAssets] = useState<{ maidata: File; audio: File; cover?: string; video?: string }>();
  const mediaSource = useRef<PlayMediaSource | null>(null);
  const media = usePlayMedia({ enabled: !result, getCanvas: () => mediaSource.current?.canvas ?? null,
    getRecordingAudio: () => mediaSource.current?.audio() ?? null });

  useEffect(() => {
    const cover = song.files.cover && URL.createObjectURL(song.files.cover);
    const video = song.files.video && URL.createObjectURL(song.files.video);
    setAssets({ maidata: song.files.maidata, audio: song.files.audio, cover, video });
    return () => {
      if (cover) URL.revokeObjectURL(cover);
      if (video) URL.revokeObjectURL(video);
    };
  }, [song]);

  const label = publicDifficultyName(song.identity.difficulty);
  const cover = assets?.cover && <img src={assets.cover} alt="" />;
  function restart() { media.stopRecording(); media.closeMirror(); setAttempt(current => current + 1); setResult(null); }
  return result ? <>
    <PlayResultCard result={result} difficultyLabel={label} cover={cover || undefined} saveStatus={null}
      actions={<>
        <button className={deck.launch} type="button" onClick={restart}>{m.play_retry()}</button>
        <Button type="button" variant="outline" onClick={onQuit}>{m.play_back_lobby()}</Button>
      </>} />
    <PlayMediaControls media={media} />
  </> : <PlayStage onQuit={onQuit}>
    {assets ? <PlayBoard key={attempt} identity={song.identity} difficultyLabel={label} settings={settings}
      hasCover={Boolean(assets.cover)} cover={cover || undefined} assets={assets} runOptions={localRun}
      appearance={appearance} inputOptions={controls} cabinetLights={cabinetLights}
      media={media} mediaSource={mediaSource} onQuit={onQuit} onRestart={restart} onFinish={setResult} />
      : <p role="status">{m.play_loading()}</p>}
  </PlayStage>;
}

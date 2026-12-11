"use client";

import { useId, useState } from "react";
import {
  ChevronDownIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  VideoIcon,
  Volume2Icon,
} from "lucide-react";
import type { MirrorMode, JudgmentLineDesign } from "@lxns-network/maimai-chart-engine";
import { motion, springSoft } from "@astrodx/ui/motion";
import { Button } from "@astrodx/ui/components/button";
import { Input } from "@astrodx/ui/components/input";
import { cn } from "@astrodx/ui/lib/utils";
import { getDictionary, type Locale } from "@/lib/i18n";
import {
  configuredDownloadSources,
  downloadSourceCopy,
} from "@/components/site/downloads/download-source-selector";
import { useDownloadsStore } from "@/components/site/downloads/downloads-store";
import { useGameSettingsStore, type FullscreenQuality } from "./store/settings-store";

type Labels = {
  displaySettings: string;
  audioSettings: string;
  videoSettings: string;
  fpsLimit: string;
  fpsUnlimited: string;
  resetOffset: string;
  videoSource: string;
  mirror: string;
  mirrorNone: string;
  mirrorH: string;
  mirrorV: string;
  mirror180: string;
  judgmentLine: string;
  jlBlind: string;
  jlNoLine: string;
  jlSimple: string;
  jlSensor: string;
  effects: string;
  slideRotation: string;
  pinkSlide: string;
  highlightEx: string;
  normalBreakSlide: string;
  fireworks: string;
  hitEffect: string;
  hud: string;
  showVideo: string;
  audio: string;
  musicVolume: string;
  soundVolume: string;
  judgeVolume: string;
  musicOffset: string;
  soundOffset: string;
  quality: string;
  qSmooth: string;
  qBalanced: string;
  qHigh: string;
};

const LABELS: Record<Locale, Labels> = {
  zh: {
    displaySettings: "显示设置",
    audioSettings: "音频设置",
    videoSettings: "视频设置",
    fpsLimit: "帧数限制",
    fpsUnlimited: "无限制",
    resetOffset: "重置偏移",
    videoSource: "视频线路",
    mirror: "镜像",
    mirrorNone: "无",
    mirrorH: "左右",
    mirrorV: "上下",
    mirror180: "旋转",
    judgmentLine: "判定线",
    jlBlind: "隐藏",
    jlNoLine: "无线",
    jlSimple: "简约",
    jlSensor: "感应区",
    effects: "效果",
    slideRotation: "Slide 箭头旋转",
    pinkSlide: "粉色 Slide 头",
    highlightEx: "高亮 EX",
    normalBreakSlide: "Break Slide 常规色",
    fireworks: "烟花",
    hitEffect: "打击特效",
    hud: "画面内计数",
    showVideo: "背景 PV",
    audio: "音频",
    musicVolume: "音乐音量",
    soundVolume: "正解音音量",
    judgeVolume: "打击音效音量",
    musicOffset: "音乐偏移 (ms)",
    soundOffset: "音效偏移 (ms)",
    quality: "全屏画质",
    qSmooth: "流畅",
    qBalanced: "均衡",
    qHigh: "高清",
  },
  en: {
    displaySettings: "Display settings",
    audioSettings: "Audio settings",
    videoSettings: "Video settings",
    fpsLimit: "FPS limit",
    fpsUnlimited: "Unlimited",
    resetOffset: "Reset offset",
    videoSource: "PV source",
    mirror: "Mirror",
    mirrorNone: "None",
    mirrorH: "Horiz.",
    mirrorV: "Vert.",
    mirror180: "Rotate",
    judgmentLine: "Judgment line",
    jlBlind: "Hidden",
    jlNoLine: "No line",
    jlSimple: "Simple",
    jlSensor: "Sensor",
    effects: "Effects",
    slideRotation: "Slide arrow rotation",
    pinkSlide: "Pink slide star",
    highlightEx: "Highlight EX",
    normalBreakSlide: "Normal-color break slide",
    fireworks: "Fireworks",
    hitEffect: "Hit effect",
    hud: "On-canvas counters",
    showVideo: "Background PV",
    audio: "Audio",
    musicVolume: "Music volume",
    soundVolume: "Answer SFX volume",
    judgeVolume: "Hit SFX volume",
    musicOffset: "Music offset (ms)",
    soundOffset: "SFX offset (ms)",
    quality: "Fullscreen quality",
    qSmooth: "Smooth",
    qBalanced: "Balanced",
    qHigh: "High",
  },
  ja: {
    displaySettings: "表示設定",
    audioSettings: "オーディオ設定",
    videoSettings: "ビデオ設定",
    fpsLimit: "フレームレート制限",
    fpsUnlimited: "無制限",
    resetOffset: "オフセットをリセット",
    videoSource: "PV 回線",
    mirror: "ミラー",
    mirrorNone: "なし",
    mirrorH: "左右",
    mirrorV: "上下",
    mirror180: "回転",
    judgmentLine: "判定ライン",
    jlBlind: "非表示",
    jlNoLine: "ラインなし",
    jlSimple: "シンプル",
    jlSensor: "センサー",
    effects: "エフェクト",
    slideRotation: "スライド矢印回転",
    pinkSlide: "ピンクスライド",
    highlightEx: "EX 強調",
    normalBreakSlide: "ブレイクスライド通常色",
    fireworks: "花火",
    hitEffect: "ヒットエフェクト",
    hud: "画面内カウンター",
    showVideo: "背景 PV",
    audio: "オーディオ",
    musicVolume: "音楽音量",
    soundVolume: "正解音音量",
    judgeVolume: "打鍵音音量",
    musicOffset: "音楽オフセット (ms)",
    soundOffset: "効果音オフセット (ms)",
    quality: "全画面画質",
    qSmooth: "スムーズ",
    qBalanced: "バランス",
    qHigh: "高画質",
  },
  zht: {
    displaySettings: "顯示設定",
    audioSettings: "音訊設定",
    videoSettings: "影片設定",
    fpsLimit: "畫面更新率上限",
    fpsUnlimited: "無上限",
    resetOffset: "重設偏移",
    videoSource: "影片來源",
    mirror: "鏡像",
    mirrorNone: "無",
    mirrorH: "左右",
    mirrorV: "上下",
    mirror180: "旋轉",
    judgmentLine: "判定線",
    jlBlind: "隱藏",
    jlNoLine: "無判定線",
    jlSimple: "簡約",
    jlSensor: "感應區",
    effects: "特效",
    slideRotation: "旋轉 Slide 箭頭",
    pinkSlide: "粉色 Slide 星星",
    highlightEx: "突顯 EX",
    normalBreakSlide: "Break Slide 使用一般配色",
    fireworks: "煙火",
    hitEffect: "擊中特效",
    hud: "畫面內計數",
    showVideo: "背景 PV",
    audio: "音訊",
    musicVolume: "音樂音量",
    soundVolume: "正解音音量",
    judgeVolume: "打擊音效音量",
    musicOffset: "音樂偏移 (ms)",
    soundOffset: "音效偏移 (ms)",
    quality: "全螢幕畫質",
    qSmooth: "流暢",
    qBalanced: "均衡",
    qHigh: "高畫質",
  },
  id: {
    displaySettings: "Pengaturan tampilan",
    audioSettings: "Pengaturan audio",
    videoSettings: "Pengaturan video",
    fpsLimit: "Batas FPS",
    fpsUnlimited: "Tanpa batas",
    resetOffset: "Atur ulang offset",
    videoSource: "Sumber PV",
    mirror: "Cermin",
    mirrorNone: "Tidak ada",
    mirrorH: "Horizontal",
    mirrorV: "Vertikal",
    mirror180: "Putar",
    judgmentLine: "Garis penilaian",
    jlBlind: "Tersembunyi",
    jlNoLine: "Tanpa garis",
    jlSimple: "Sederhana",
    jlSensor: "Area sensor",
    effects: "Efek",
    slideRotation: "Rotasi panah slide",
    pinkSlide: "Bintang slide merah muda",
    highlightEx: "Sorot EX",
    normalBreakSlide: "Warna biasa untuk break slide",
    fireworks: "Kembang api",
    hitEffect: "Efek ketukan",
    hud: "Penghitung di layar",
    showVideo: "PV latar",
    audio: "Audio",
    musicVolume: "Volume musik",
    soundVolume: "Volume bunyi panduan",
    judgeVolume: "Volume efek suara ketukan",
    musicOffset: "Offset musik (ms)",
    soundOffset: "Offset efek suara (ms)",
    quality: "Kualitas layar penuh",
    qSmooth: "Lancar",
    qBalanced: "Seimbang",
    qHigh: "Tinggi",
  },
  vi: {
    displaySettings: "Cài đặt hiển thị",
    audioSettings: "Cài đặt âm thanh",
    videoSettings: "Cài đặt video",
    fpsLimit: "Giới hạn FPS",
    fpsUnlimited: "Không giới hạn",
    resetOffset: "Đặt lại độ lệch",
    videoSource: "Nguồn PV",
    mirror: "Lật gương",
    mirrorNone: "Không lật",
    mirrorH: "Ngang",
    mirrorV: "Dọc",
    mirror180: "Xoay",
    judgmentLine: "Vạch phán định",
    jlBlind: "Ẩn",
    jlNoLine: "Không có vạch",
    jlSimple: "Đơn giản",
    jlSensor: "Vùng cảm ứng",
    effects: "Hiệu ứng",
    slideRotation: "Xoay mũi tên slide",
    pinkSlide: "Ngôi sao slide màu hồng",
    highlightEx: "Làm nổi bật EX",
    normalBreakSlide: "Break slide dùng màu thường",
    fireworks: "Pháo hoa",
    hitEffect: "Hiệu ứng khi chạm",
    hud: "Bộ đếm trên màn hình",
    showVideo: "PV nền",
    audio: "Âm thanh",
    musicVolume: "Âm lượng nhạc",
    soundVolume: "Âm lượng tiếng gõ mẫu",
    judgeVolume: "Âm lượng tiếng chạm",
    musicOffset: "Độ lệch của nhạc (ms)",
    soundOffset: "Độ lệch của hiệu ứng âm thanh (ms)",
    quality: "Chất lượng toàn màn hình",
    qSmooth: "Mượt",
    qBalanced: "Cân bằng",
    qHigh: "Cao",
  },
  ko: {
    displaySettings: "화면 설정",
    audioSettings: "오디오 설정",
    videoSettings: "동영상 설정",
    fpsLimit: "프레임 제한",
    fpsUnlimited: "제한 없음",
    resetOffset: "오프셋 초기화",
    videoSource: "PV 소스",
    mirror: "미러",
    mirrorNone: "없음",
    mirrorH: "좌우",
    mirrorV: "상하",
    mirror180: "회전",
    judgmentLine: "판정선",
    jlBlind: "숨김",
    jlNoLine: "판정선 없음",
    jlSimple: "간단",
    jlSensor: "센서 영역",
    effects: "효과",
    slideRotation: "슬라이드 화살표 회전",
    pinkSlide: "분홍색 슬라이드 별",
    highlightEx: "EX 강조",
    normalBreakSlide: "브레이크 슬라이드에 일반 색상 적용",
    fireworks: "불꽃놀이",
    hitEffect: "타격 효과",
    hud: "화면에 카운터 표시",
    showVideo: "배경 PV",
    audio: "오디오",
    musicVolume: "음악 볼륨",
    soundVolume: "정답음 볼륨",
    judgeVolume: "타격음 볼륨",
    musicOffset: "음악 오프셋 (ms)",
    soundOffset: "효과음 오프셋 (ms)",
    quality: "전체 화면 화질",
    qSmooth: "부드러움",
    qBalanced: "균형",
    qHigh: "고화질",
  },
  ms: {
    displaySettings: "Tetapan paparan",
    audioSettings: "Tetapan audio",
    videoSettings: "Tetapan video",
    fpsLimit: "Had FPS",
    fpsUnlimited: "Tanpa had",
    resetOffset: "Tetapkan semula ofset",
    videoSource: "Sumber PV",
    mirror: "Cermin",
    mirrorNone: "Tiada",
    mirrorH: "Mendatar",
    mirrorV: "Menegak",
    mirror180: "Putar",
    judgmentLine: "Garisan penilaian",
    jlBlind: "Tersembunyi",
    jlNoLine: "Tiada garisan",
    jlSimple: "Ringkas",
    jlSensor: "Kawasan sensor",
    effects: "Kesan",
    slideRotation: "Putaran anak panah slide",
    pinkSlide: "Bintang slide merah jambu",
    highlightEx: "Serlahkan EX",
    normalBreakSlide: "Warna biasa untuk break slide",
    fireworks: "Bunga api",
    hitEffect: "Kesan ketukan",
    hud: "Pembilang pada skrin",
    showVideo: "PV latar belakang",
    audio: "Audio",
    musicVolume: "Kelantangan muzik",
    soundVolume: "Kelantangan bunyi panduan",
    judgeVolume: "Kelantangan kesan bunyi ketukan",
    musicOffset: "Ofset muzik (ms)",
    soundOffset: "Ofset kesan bunyi (ms)",
    quality: "Kualiti skrin penuh",
    qSmooth: "Lancar",
    qBalanced: "Seimbang",
    qHigh: "Tinggi",
  },
  fil: {
    displaySettings: "Mga setting ng display",
    audioSettings: "Mga setting ng audio",
    videoSettings: "Mga setting ng video",
    fpsLimit: "Limitasyon sa FPS",
    fpsUnlimited: "Walang limitasyon",
    resetOffset: "I-reset ang offset",
    videoSource: "Pinagmulan ng PV",
    mirror: "Pag-mirror",
    mirrorNone: "Wala",
    mirrorH: "Pahalang",
    mirrorV: "Patayo",
    mirror180: "Paikutin",
    judgmentLine: "Linya ng paghusga",
    jlBlind: "Nakatago",
    jlNoLine: "Walang linya",
    jlSimple: "Simple",
    jlSensor: "Lugar ng sensor",
    effects: "Mga effect",
    slideRotation: "Pag-ikot ng arrow ng slide",
    pinkSlide: "Pink na bituin ng slide",
    highlightEx: "I-highlight ang EX",
    normalBreakSlide: "Karaniwang kulay ng break slide",
    fireworks: "Paputok",
    hitEffect: "Effect kapag tumama",
    hud: "Mga counter sa screen",
    showVideo: "PV sa background",
    audio: "Audio",
    musicVolume: "Volume ng musika",
    soundVolume: "Volume ng gabay na tunog",
    judgeVolume: "Volume ng tunog sa pagtama",
    musicOffset: "Offset ng musika (ms)",
    soundOffset: "Offset ng mga sound effect (ms)",
    quality: "Kalidad sa buong screen",
    qSmooth: "Makinis",
    qBalanced: "Balanse",
    qHigh: "Mataas",
  },
};

function SegButton<T extends string>({
  value,
  current,
  onSelect,
  pillId,
  children,
}: {
  value: T;
  current: T;
  onSelect: (v: T) => void;
  /** Shared layoutId so the active pill glides between this group's buttons. */
  pillId: string;
  children: React.ReactNode;
}) {
  const active = value === current;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => onSelect(value)}
      className={cn(
        "relative",
        // The active look (bg-primary) lives on the gliding pill; the button
        // itself only carries the matching text color.
        active &&
          "border-transparent text-primary-foreground hover:bg-transparent hover:text-primary-foreground dark:bg-transparent dark:hover:bg-transparent",
      )}
    >
      {active ? (
        <motion.span
          layoutId={pillId}
          transition={springSoft}
          aria-hidden="true"
          className="absolute -inset-px rounded-[inherit] bg-primary"
        />
      ) : null}
      <span className="relative z-10">{children}</span>
    </Button>
  );
}

function Toggle({
  active,
  onToggle,
  children,
}: {
  active: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={active ? "default" : "outline"}
      onClick={onToggle}
      aria-pressed={active}
    >
      {children}
    </Button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

export function ChartSettingsDisplay({ locale = "zh" }: { locale?: Locale }) {
  const s = useGameSettingsStore();
  const t = LABELS[locale];
  // The two HUD counters are drawn by the engine inside the canvas, so their
  // wording comes from the shared preview dictionary — the same strings that
  // end up in an exported PNG or GIF.
  const preview = getDictionary(locale).preview;
  // One layoutId per segmented group, so each group's active pill glides
  // independently (and two mounted panels never fight over the same id).
  const pillId = useId();

  return (
    <div className="flex flex-col gap-4">
      <Field label={t.mirror}>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["none", t.mirrorNone],
              ["horizontal", t.mirrorH],
              ["vertical", t.mirrorV],
              ["rotate180", t.mirror180],
            ] as [MirrorMode, string][]
          ).map(([v, label]) => (
            <SegButton
              key={v}
              value={v}
              current={s.mirrorMode}
              onSelect={s.setMirrorMode}
              pillId={`${pillId}-mirror`}
            >
              {label}
            </SegButton>
          ))}
        </div>
      </Field>

      <Field label={t.judgmentLine}>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["blind", t.jlBlind],
              ["noLine", t.jlNoLine],
              ["simple", t.jlSimple],
              ["sensor", t.jlSensor],
            ] as [JudgmentLineDesign, string][]
          ).map(([v, label]) => (
            <SegButton
              key={v}
              value={v}
              current={s.judgmentLineDesign}
              onSelect={s.setJudgmentLineDesign}
              pillId={`${pillId}-judgment`}
            >
              {label}
            </SegButton>
          ))}
        </div>
      </Field>

      <Field label={t.effects}>
        <div className="flex flex-wrap gap-1.5">
          <Toggle active={s.slideRotation} onToggle={() => s.setSlideRotation(!s.slideRotation)}>
            {t.slideRotation}
          </Toggle>
          <Toggle active={s.pinkSlideStart} onToggle={() => s.setPinkSlideStart(!s.pinkSlideStart)}>
            {t.pinkSlide}
          </Toggle>
          <Toggle active={s.highlightExNotes} onToggle={() => s.setHighlightExNotes(!s.highlightExNotes)}>
            {t.highlightEx}
          </Toggle>
          <Toggle
            active={s.normalColorBreakSlide}
            onToggle={() => s.setNormalColorBreakSlide(!s.normalColorBreakSlide)}
          >
            {t.normalBreakSlide}
          </Toggle>
          <Toggle active={s.showFireworks} onToggle={() => s.setShowFireworks(!s.showFireworks)}>
            {t.fireworks}
          </Toggle>
          <Toggle active={s.showHitEffect} onToggle={() => s.setShowHitEffect(!s.showHitEffect)}>
            {t.hitEffect}
          </Toggle>
        </div>
      </Field>

      <Field label={t.hud}>
        <div className="flex flex-wrap gap-1.5">
          <Toggle active={s.showNoteTotal} onToggle={() => s.setShowNoteTotal(!s.showNoteTotal)}>
            {preview.hudNoteTotalToggle}
          </Toggle>
          <Toggle
            active={s.showBreakCount}
            onToggle={() => s.setShowBreakCount(!s.showBreakCount)}
          >
            {preview.hudBreakCountToggle}
          </Toggle>
        </div>
      </Field>

      <Field label={t.fpsLimit}>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["0", t.fpsUnlimited],
              ["120", "120 FPS"],
              ["60", "60 FPS"],
            ] as [string, string][]
          ).map(([v, label]) => (
            <SegButton
              key={v}
              value={v}
              current={String(s.fpsLimit)}
              onSelect={(value) => s.setFpsLimit(Number(value))}
              pillId={`${pillId}-fps`}
            >
              {label}
            </SegButton>
          ))}
        </div>
      </Field>

      <Field label={t.quality}>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["smooth", t.qSmooth],
              ["balanced", t.qBalanced],
              ["high", t.qHigh],
            ] as [FullscreenQuality, string][]
          ).map(([v, label]) => (
            <SegButton
              key={v}
              value={v}
              current={s.fullscreenQuality}
              onSelect={s.setFullscreenQuality}
              pillId={`${pillId}-quality`}
            >
              {label}
            </SegButton>
          ))}
        </div>
      </Field>
    </div>
  );
}

export function ChartSettingsAudio({ locale = "zh" }: { locale?: Locale }) {
  const s = useGameSettingsStore();
  const t = LABELS[locale];

  return (
    // Column count follows the CARD's width, not the viewport: this section
    // lives both in the narrow sidebar (1 col) and the wide fullscreen panel
    // (2 cols) — a viewport breakpoint overflowed the sidebar.
    <div className="@container flex flex-col gap-4">
      <Field label={t.audio}>
        <div className="grid gap-3 @md:grid-cols-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-24 shrink-0">{t.musicVolume}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.musicVolume}
              onChange={(e) => s.setMusicVolume(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-primary"
              aria-label={t.musicVolume}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-24 shrink-0">{t.soundVolume}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.soundVolume}
              onChange={(e) => s.setSoundVolume(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-primary"
              aria-label={t.soundVolume}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-24 shrink-0">{t.judgeVolume}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.judgeVolume}
              onChange={(e) => s.setJudgeVolume(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-primary"
              aria-label={t.judgeVolume}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-24 shrink-0">{t.musicOffset}</span>
            <Input
              type="number"
              value={s.musicOffset}
              onChange={(e) => s.setMusicOffset(Number(e.target.value) || 0)}
              className="h-8 min-w-0 flex-1"
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t.resetOffset}
              title={t.resetOffset}
              onClick={() => s.setMusicOffset(0)}
            >
              <RotateCcwIcon aria-hidden="true" />
            </Button>
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-24 shrink-0">{t.soundOffset}</span>
            <Input
              type="number"
              value={s.soundOffset}
              onChange={(e) => s.setSoundOffset(Number(e.target.value) || 0)}
              className="h-8 min-w-0 flex-1"
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t.resetOffset}
              title={t.resetOffset}
              onClick={() => s.setSoundOffset(0)}
            >
              <RotateCcwIcon aria-hidden="true" />
            </Button>
          </label>
        </div>
      </Field>
    </div>
  );
}

export function ChartSettingsVideo({ locale = "zh" }: { locale?: Locale }) {
  const s = useGameSettingsStore();
  const t = LABELS[locale];
  const pillId = useId();
  const customSources = useDownloadsStore((state) => state.customSources);
  const sourcePicker = getDictionary(locale).downloads.sourcePicker;
  const sources = configuredDownloadSources(customSources);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5">
        <Toggle active={s.showVideo} onToggle={() => s.setShowVideo(!s.showVideo)}>
          {t.showVideo}
        </Toggle>
      </div>

      {/* Which chart-media mirror serves the PV (upstream's 视频服务器).
          Buttons instead of a Select: SelectContent portals to body, which is
          invisible inside the fullscreened settings panel. */}
      <Field label={t.videoSource}>
        <div className="flex flex-wrap gap-1.5">
          {sources.map((source) => (
            <SegButton
              key={source.id}
              value={source.id}
              current={s.videoSourceId}
              onSelect={s.setVideoSourceId}
              pillId={`${pillId}-video-source`}
            >
              {downloadSourceCopy(source, sourcePicker).name}
            </SegButton>
          ))}
        </div>
      </Field>
    </div>
  );
}

function SettingsGroupCard({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded-lg border border-border/60 bg-card/40">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-sm font-medium"
      >
        <span className="flex items-center gap-2">
          {icon}
          {title}
        </span>
        <ChevronDownIcon
          className={cn("size-4 transition-transform", expanded && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      {expanded ? <div className="px-4 pb-4">{children}</div> : null}
    </div>
  );
}

/** Sidebar variant (upstream parity): independent display / audio / video
 *  collapsible groups instead of one gear-toggled panel under the player. */
export function ChartSettingsGroups({ locale = "zh" }: { locale?: Locale }) {
  const t = LABELS[locale];
  return (
    <>
      <SettingsGroupCard
        icon={<SlidersHorizontalIcon className="size-4" aria-hidden="true" />}
        title={t.displaySettings}
      >
        <ChartSettingsDisplay locale={locale} />
      </SettingsGroupCard>
      <SettingsGroupCard
        icon={<Volume2Icon className="size-4" aria-hidden="true" />}
        title={t.audioSettings}
      >
        <ChartSettingsAudio locale={locale} />
      </SettingsGroupCard>
      <SettingsGroupCard
        icon={<VideoIcon className="size-4" aria-hidden="true" />}
        title={t.videoSettings}
      >
        <ChartSettingsVideo locale={locale} />
      </SettingsGroupCard>
    </>
  );
}

export default ChartSettingsGroups;

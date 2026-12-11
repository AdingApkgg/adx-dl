"use client";

import { KeyboardIcon } from "lucide-react";
import type { Locale } from "@/lib/i18n";

const KEYS = ["Space", "← →", "Shift+← →", "↑ ↓", ", .", "R", "F"] as const;

const COPY: Record<Locale, { title: string; actions: Record<(typeof KEYS)[number], string> }> = {
  zh: {
    title: "键盘快捷键",
    actions: {
      Space: "播放 / 暂停",
      "← →": "步进位置",
      "Shift+← →": "步进小节",
      "↑ ↓": "流速",
      ", .": "上 / 下一小节",
      R: "重播当前小节",
      F: "全屏",
    },
  },
  en: {
    title: "Keyboard shortcuts",
    actions: {
      Space: "Play / pause",
      "← →": "Step position",
      "Shift+← →": "Step measure",
      "↑ ↓": "Hi-speed",
      ", .": "Prev / next measure",
      R: "Replay measure",
      F: "Fullscreen",
    },
  },
  ja: {
    title: "キーボードショートカット",
    actions: {
      Space: "再生 / 一時停止",
      "← →": "位置ステップ",
      "Shift+← →": "小節ステップ",
      "↑ ↓": "ハイスピード",
      ", .": "前 / 次の小節",
      R: "現在の小節を再生",
      F: "全画面",
    },
  },
  zht: {
    title: "鍵盤快捷鍵",
    actions: {
      Space: "播放 / 暫停",
      "← →": "逐步移動播放位置",
      "Shift+← →": "逐小節移動",
      "↑ ↓": "流速",
      ", .": "上一 / 下一小節",
      R: "重播目前小節",
      F: "全螢幕",
    },
  },
  id: {
    title: "Pintasan papan ketik",
    actions: {
      Space: "Putar / jeda",
      "← →": "Geser posisi pemutaran",
      "Shift+← →": "Geser satu birama",
      "↑ ↓": "Kecepatan not",
      ", .": "Birama sebelumnya / berikutnya",
      R: "Ulangi birama saat ini",
      F: "Layar penuh",
    },
  },
  vi: {
    title: "Phím tắt",
    actions: {
      Space: "Phát / Tạm dừng",
      "← →": "Dịch vị trí phát",
      "Shift+← →": "Dịch từng ô nhịp",
      "↑ ↓": "Tốc độ nốt",
      ", .": "Ô nhịp trước / sau",
      R: "Phát lại ô nhịp hiện tại",
      F: "Toàn màn hình",
    },
  },
  ko: {
    title: "키보드 단축키",
    actions: {
      Space: "재생 / 일시 정지",
      "← →": "재생 위치 조금씩 이동",
      "Shift+← →": "마디 단위로 이동",
      "↑ ↓": "노트 속도",
      ", .": "이전 / 다음 마디",
      R: "현재 마디 다시 재생",
      F: "전체 화면",
    },
  },
  ms: {
    title: "Pintasan papan kekunci",
    actions: {
      Space: "Main / jeda",
      "← →": "Anjak kedudukan main balik",
      "Shift+← →": "Anjak satu bar",
      "↑ ↓": "Kelajuan not",
      ", .": "Bar sebelumnya / seterusnya",
      R: "Mainkan semula bar semasa",
      F: "Skrin penuh",
    },
  },
  fil: {
    title: "Mga keyboard shortcut",
    actions: {
      Space: "I-play / i-pause",
      "← →": "Iusog ang posisyon ng playback",
      "Shift+← →": "Iusog nang tig-isang measure",
      "↑ ↓": "Bilis ng mga note",
      ", .": "Nakaraan / susunod na measure",
      R: "Ulitin ang kasalukuyang measure",
      F: "Buong screen",
    },
  },
};

// Always expanded (upstream parity): the reference card is a plain static
// list, so the shortcuts stay discoverable without an extra click.
export function ChartShortcuts({
  locale = "zh",
  hint,
}: {
  locale?: Locale;
  /** Localized note that shortcuts require the player to be focused. */
  hint?: string;
}) {
  const { title, actions } = COPY[locale];
  return (
    <div className="rounded-lg border border-border/60 bg-card/40">
      <p className="flex items-center gap-2 px-4 pt-3 pb-2 text-sm font-medium">
        <KeyboardIcon className="size-4" aria-hidden="true" />
        {title}
      </p>
      {hint ? <p className="px-4 pb-2 text-xs text-muted-foreground">{hint}</p> : null}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 px-4 pb-4 sm:grid-cols-2">
        {KEYS.map((key) => (
          <div key={key} className="flex items-center justify-between gap-3">
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
              {key}
            </kbd>
            <span className="text-xs text-muted-foreground">{actions[key]}</span>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default ChartShortcuts;

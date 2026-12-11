import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { getBrowserCompatibilityCopy } from "@/lib/browser-compatibility-copy";
import { buildChartDescription, type CatalogEntry } from "@/lib/catalog-shared";
import { chartPreviewDescription, chartPreviewSeoTitle } from "@/lib/chart-preview-copy";
import {
  ChartSettingsAudio,
  ChartSettingsDisplay,
  ChartSettingsGroups,
  ChartSettingsVideo,
} from "./chart-settings";
import { ChartShortcuts } from "./chart-shortcuts";
import { ChartSpeedCard } from "./chart-speed-card";

const entry: CatalogEntry = {
  id: "test-chart",
  remote_dir_name: "test-chart",
  title: "曲名",
  title_en: "Song title",
  artist: "作曲者",
  artist_en: "Artist",
  category: "Remote",
  subcategory: "maimai DX",
  source_archive: "",
  source_folder: "",
  version: "maimai DX",
  genre: "",
  cabinet: "DX",
  short_id: "1",
  bpm: 150,
  offset: 0,
  download_mode: "onsite",
  download_url: "",
  source_url: "",
  license_note: "",
  files: { maidata: "maidata.txt", maidata_dx: "", audio: "track.mp3", background: "", pv: "" },
  assets: { has_audio: true, has_background: false, has_pv: false, has_dx_chart: false },
  media: { entry_base_url: "", cover_url: "", audio_url: "", pv_url: "" },
  difficulties: [{ slot: 4, level: "12+", designer: "Designer" }],
};

const cases = [
  { locale: "zht", preview: "譜面預覽", intro: "線上預覽譜面", summary: "種難度", play: "線上遊玩", browser: "瀏覽器相容性", shortcuts: "鍵盤快捷鍵", fullscreen: "全螢幕", display: "顯示設定", frame: "畫面更新率上限", reset: "重設偏移", video: "影片來源", speed: "播放速度" },
  { locale: "id", preview: "Pratinjau Chart", intro: "Pratinjau chart ini", summary: "tingkat kesulitan", play: "Main daring", browser: "Kompatibilitas browser", shortcuts: "Pintasan papan ketik", fullscreen: "Layar penuh", display: "Pengaturan tampilan", frame: "Batas FPS", reset: "Atur ulang offset", video: "Sumber PV", speed: "Kecepatan pemutaran" },
  { locale: "vi", preview: "Xem trước chart", intro: "Xem trước chart này", summary: "độ khó", play: "Chơi trực tuyến", browser: "Tương thích trình duyệt", shortcuts: "Phím tắt", fullscreen: "Toàn màn hình", display: "Cài đặt hiển thị", frame: "Giới hạn FPS", reset: "Đặt lại độ lệch", video: "Nguồn PV", speed: "Tốc độ phát" },
  { locale: "ko", preview: "채보 미리보기", intro: "채보를 온라인으로", summary: "난이도", play: "온라인 플레이", browser: "브라우저 호환성", shortcuts: "키보드 단축키", fullscreen: "전체 화면", display: "화면 설정", frame: "프레임 제한", reset: "오프셋 초기화", video: "PV 소스", speed: "재생 속도" },
  { locale: "ms", preview: "Pratonton Carta", intro: "Pratonton carta ini", summary: "pilihan kesukaran", play: "Main dalam talian", browser: "Keserasian pelayar", shortcuts: "Pintasan papan kekunci", fullscreen: "Skrin penuh", display: "Tetapan paparan", frame: "Had FPS", reset: "Tetapkan semula ofset", video: "Sumber PV", speed: "Kelajuan main balik" },
  { locale: "fil", preview: "Preview ng Chart", intro: "I-preview ang chart", summary: "antas ng hirap", play: "Maglaro online", browser: "Compatibility ng browser", shortcuts: "Mga keyboard shortcut", fullscreen: "Buong screen", display: "Mga setting ng display", frame: "Limitasyon sa FPS", reset: "I-reset ang offset", video: "Pinagmulan ng PV", speed: "Bilis ng playback" },
] as const;

for (const c of cases) {
  test(`${c.locale}: localizes preview and browser copy without renaming the song or keys`, () => {
    const { locale } = c;
    expect(chartPreviewSeoTitle(entry, locale)).toBe(`曲名 AstroDX ${c.preview}`);
    const description = chartPreviewDescription(entry, locale);
    const summary = buildChartDescription(entry, locale);
    expect(summary).toContain(c.summary);
    expect(summary).toContain(entry.title);
    expect(summary).toContain(entry.artist);
    expect(description.startsWith(c.intro)).toBe(true);
    expect(description.endsWith(summary)).toBe(true);

    const compatibility = getBrowserCompatibilityCopy(locale);
    expect(compatibility.title).toBe(c.browser);
    expect(compatibility.noScript).toContain("JavaScript");
    expect(compatibility.diagnosticHelp).not.toBe(getBrowserCompatibilityCopy("en").diagnosticHelp);
  });

  test(`${c.locale}: renders shortcuts, settings and accessible speed controls`, () => {
    const { locale } = c;
    const shortcuts = renderToStaticMarkup(<ChartShortcuts locale={locale} />);
    expect(shortcuts).toContain(c.shortcuts);
    expect(shortcuts).toContain(c.fullscreen);
    expect(Array.from(shortcuts.matchAll(/<kbd[^>]*>([^<]+)<\/kbd>/g), (m) => m[1])).toEqual([
      "Space", "← →", "Shift+← →", "↑ ↓", ", .", "R", "F",
    ]);

    expect(renderToStaticMarkup(<ChartSettingsGroups locale={locale} />)).toContain(c.display);
    expect(renderToStaticMarkup(<ChartSettingsDisplay locale={locale} />)).toContain(c.frame);
    expect(renderToStaticMarkup(<ChartSettingsAudio locale={locale} />)).toContain(`aria-label="${c.reset}"`);
    expect(renderToStaticMarkup(<ChartSettingsVideo locale={locale} />)).toContain(c.video);
    const speed = renderToStaticMarkup(<ChartSpeedCard locale={locale} />);
    expect(speed).toContain(`aria-label="${c.speed}"`);
    expect(speed).toContain("aria-description=");
  });
}

test("legacy preview title retains the English alias only in English", () => {
  expect(chartPreviewSeoTitle(entry, "en")).toBe("Song title AstroDX Chart Preview");
  expect(chartPreviewSeoTitle(entry, "zh")).toBe("曲名 AstroDX 谱面预览");
  expect(chartPreviewSeoTitle(entry, "ja")).toBe("曲名 AstroDX 譜面プレビュー");
});

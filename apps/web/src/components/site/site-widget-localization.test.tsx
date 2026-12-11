import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { getLive2DCopy } from "./live2d/live2d-copy";
import { getMusicPlayerCopy } from "./music-player/music-player-copy";
import { SiteUptime } from "./site-uptime";

const cases = [
  { locale: "zht", playlist: "開啟播放佇列與播放清單", count: "7 首", mascot: "看板娘工具列", dialogue: "台詞維持原文", founded: "本站成立於 2026 年 6 月 13 日" },
  { locale: "id", playlist: "Buka antrean dan daftar putar", count: "7 lagu", mascot: "Alat maskot", dialogue: "Mandarin", founded: "Daring sejak 13 Juni 2026" },
  { locale: "vi", playlist: "Mở hàng đợi và danh sách phát", count: "7 bài", mascot: "Công cụ linh vật", dialogue: "tiếng Trung", founded: "Hoạt động từ ngày 13 tháng 6 năm 2026" },
  { locale: "ko", playlist: "재생 대기열 및 재생목록 열기", count: "7곡", mascot: "마스코트 도구 모음", dialogue: "중국어", founded: "2026년 6월 13일 개설" },
  { locale: "ms", playlist: "Buka baris gilir dan senarai main", count: "7 lagu", mascot: "Alat maskot", dialogue: "bahasa Cina", founded: "Dalam talian sejak 13 Jun 2026" },
  { locale: "fil", playlist: "Buksan ang pila ng kanta at mga playlist", count: "7 kanta", mascot: "Mga tool ng mascot", dialogue: "wikang Chinese", founded: "Online mula noong Hunyo 13, 2026" },
] as const;

for (const c of cases) {
  test(`${c.locale}: localizes the music controls and count without changing play mode IDs`, () => {
    const music = getMusicPlayerCopy(c.locale);
    expect(music.openPlaylist).toBe(c.playlist);
    expect(music.trackCount(7)).toBe(c.count);
    const modes = ["sequence", "shuffle", "repeat-one"] as const;
    expect(Object.keys(music.mode)).toEqual([...modes]);
    expect(Object.keys(music.modeHint)).toEqual([...modes]);
    for (const mode of modes) {
      expect(music.modeHint[mode]).not.toBe(getMusicPlayerCopy("en").modeHint[mode]);
    }
  });

  test(`${c.locale}: localizes the mascot controls, credits and notice about original speech`, () => {
    const mascot = getLive2DCopy(c.locale);
    expect(mascot.toolbar).toBe(c.mascot);
    expect(mascot.page.tapHint).toContain(c.dialogue);
    expect(mascot.page.credits).toContain("AdingApkgg/live2d-api");
    expect(mascot.page.credits).toContain("Live2D Cubism 2 Core");
  });

  test(`${c.locale}: renders the localized founding date without a server-side ticker`, () => {
    const html = renderToStaticMarkup(<SiteUptime locale={c.locale} />);
    expect(html).toContain(c.founded);
    expect(html).not.toContain("tabular-nums");
  });
}

import type { Locale } from "./i18n";
import type { SourceStep } from "./chart-source";

function labels(title: string, game: string, transcription: string, conversion: string, publisher: string, archive: string, site: string, unknown: string) {
  return { title, game, transcription, conversion, publisher, archive, site, unknown };
}

export const sourceCopy = {
  zh: labels("谱面来源", "游戏", "转录", "转换工具", "发布者", "收录来源", "本站", "来源未记录"),
  zht: labels("譜面來源", "遊戲", "轉錄", "轉換工具", "發佈者", "收錄來源", "本站", "來源未記錄"),
  en: labels("Chart source", "Game", "Transcription", "Converter", "Publisher", "Archive", "This site", "Source unknown"),
  ja: labels("譜面の出典", "ゲーム", "譜面起こし", "変換ツール", "公開者", "入手元", "当サイト", "出典不明"),
  id: labels("Sumber chart", "Gim", "Transkripsi", "Konverter", "Penerbit", "Arsip", "Situs ini", "Sumber tidak diketahui"),
  vi: labels("Nguồn chart", "Trò chơi", "Chép chart", "Chuyển đổi", "Nhà phát hành", "Kho lưu trữ", "Trang này", "Chưa rõ nguồn"),
  ko: labels("채보 출처", "게임", "채보 기록", "변환 도구", "배포자", "자료 출처", "현재 사이트", "출처 미상"),
  ms: labels("Sumber carta", "Permainan", "Transkripsi", "Penukar", "Penerbit", "Arkib", "Laman ini", "Sumber tidak diketahui"),
  fil: labels("Pinagmulan ng chart", "Laro", "Transkripsyon", "Converter", "Tagalathala", "Archive", "Site na ito", "Di-tukoy na pinagmulan"),
} satisfies Record<Locale, Record<SourceStep["role"] | "title", string>>;

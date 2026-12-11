import { buildChartDescription, formatEntryTitle, type CatalogEntry } from "./catalog-shared";
import type { Locale } from "./i18n";

const copy = {
  zh: {
    title: "谱面预览",
    introduction: "在线预览谱面，切换难度、调整播放速度并分享指定播放位置。",
  },
  en: {
    title: "Chart Preview",
    introduction: "Preview this chart online, switch difficulty, adjust playback speed and share a playback position.",
  },
  ja: {
    title: "譜面プレビュー",
    introduction: "譜面をオンラインでプレビュー。難易度と再生速度を切り替え、再生位置を共有できます。",
  },
  zht: {
    title: "譜面預覽",
    introduction: "線上預覽譜面、切換難度、調整播放速度，並分享指定的播放位置。",
  },
  id: {
    title: "Pratinjau Chart",
    introduction: "Pratinjau chart ini secara daring, ganti tingkat kesulitan, atur kecepatan, dan bagikan posisi pemutaran.",
  },
  vi: {
    title: "Xem trước chart",
    introduction: "Xem trước chart này trực tuyến, đổi độ khó, chỉnh tốc độ phát và chia sẻ vị trí phát cụ thể.",
  },
  ko: {
    title: "채보 미리보기",
    introduction: "채보를 온라인으로 미리 보고, 난이도와 재생 속도를 바꾸고, 원하는 재생 위치를 공유할 수 있습니다.",
  },
  ms: {
    title: "Pratonton Carta",
    introduction: "Pratonton carta ini dalam talian, tukar tahap kesukaran, laraskan kelajuan main balik dan kongsi kedudukan main balik.",
  },
  fil: {
    title: "Preview ng Chart",
    introduction: "I-preview ang chart online, palitan ang difficulty, ayusin ang bilis ng playback, at magbahagi ng posisyon sa playback.",
  },
} satisfies Record<Locale, { title: string; introduction: string }>;

export function chartPreviewSeoTitle(entry: CatalogEntry, locale: Locale): string {
  return `${formatEntryTitle(entry, locale)} AstroDX ${copy[locale].title}`;
}

export function chartPreviewDescription(entry: CatalogEntry, locale: Locale): string {
  return `${copy[locale].introduction} ${buildChartDescription(entry, locale)}`;
}

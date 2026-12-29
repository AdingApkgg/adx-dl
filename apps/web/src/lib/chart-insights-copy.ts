import type { Locale } from "./i18n";
import type { ChartTag } from "./saltmeta";

type InsightsCopy = {
  title: string;
  tags: string;
  constants: string;
  regions: Record<"cn" | "jp" | "intl" | "us", string>;
  fit: string;
  average: string;
  samples: string;
  grades: string;
  combos: string;
  none: string;
  source: string;
};

export const insightsCopy = {
  zh: {
    title: "谱面数据", tags: "标签", constants: "分区定数",
    regions: { cn: "国服", jp: "日服", intl: "国际服", us: "美服" },
    fit: "拟合难度", average: "平均达成率", samples: "样本数",
    grades: "评级分布", combos: "连击分布", none: "未 FC", source: "数据来源",
  },
  zht: {
    title: "譜面數據", tags: "標籤", constants: "各區定數",
    regions: { cn: "中國版", jp: "日本版", intl: "國際版", us: "美國版" },
    fit: "擬合難度", average: "平均達成率", samples: "樣本數",
    grades: "評級分布", combos: "連擊分布", none: "未 FC", source: "資料來源",
  },
  en: {
    title: "Chart data", tags: "Tags", constants: "Regional constants",
    regions: { cn: "China", jp: "Japan", intl: "International", us: "US" },
    fit: "Fitted difficulty", average: "Avg. achievement", samples: "Samples",
    grades: "Grades", combos: "Combos", none: "No FC", source: "Sources",
  },
  ja: {
    title: "譜面データ", tags: "タグ", constants: "地域別の譜面定数",
    regions: { cn: "中国版", jp: "日本版", intl: "国際版", us: "米国版" },
    fit: "推定難易度", average: "平均達成率", samples: "サンプル数",
    grades: "ランク分布", combos: "コンボ分布", none: "FC 未達", source: "データ提供",
  },
  id: {
    title: "Data chart", tags: "Tag", constants: "Konstanta per wilayah",
    regions: { cn: "Tiongkok", jp: "Jepang", intl: "Internasional", us: "AS" },
    fit: "Estimasi kesulitan", average: "Rata-rata capaian", samples: "Sampel",
    grades: "Peringkat", combos: "Kombo", none: "Tanpa FC", source: "Sumber",
  },
  vi: {
    title: "Dữ liệu chart", tags: "Thẻ", constants: "Hằng số theo khu vực",
    regions: { cn: "Trung Quốc", jp: "Nhật Bản", intl: "Quốc tế", us: "Mỹ" },
    fit: "Độ khó ước tính", average: "Thành tích TB", samples: "Số mẫu",
    grades: "Phân bố hạng", combos: "Phân bố combo", none: "Chưa FC", source: "Nguồn",
  },
  ko: {
    title: "채보 데이터", tags: "태그", constants: "지역별 보면 상수",
    regions: { cn: "중국", jp: "일본", intl: "국제", us: "미국" },
    fit: "추정 난이도", average: "평균 달성률", samples: "표본 수",
    grades: "랭크 분포", combos: "콤보 분포", none: "FC 미달", source: "출처",
  },
  ms: {
    title: "Data carta", tags: "Tag", constants: "Pemalar mengikut rantau",
    regions: { cn: "China", jp: "Jepun", intl: "Antarabangsa", us: "AS" },
    fit: "Anggaran kesukaran", average: "Purata pencapaian", samples: "Sampel",
    grades: "Taburan gred", combos: "Taburan kombo", none: "Tiada FC", source: "Sumber",
  },
  fil: {
    title: "Datos ng chart", tags: "Mga tag", constants: "Constant bawat rehiyon",
    regions: { cn: "China", jp: "Japan", intl: "Global", us: "US" },
    fit: "Tinatayang hirap", average: "Average na resulta", samples: "Mga sample",
    grades: "Mga grado", combos: "Mga combo", none: "Walang FC", source: "Pinagmulan",
  },
} satisfies Record<Locale, InsightsCopy>;

// Use the source text as the key so future additions and renamed tags fall back safely.
const traditionalTags = new Map([
  ["转圈", "轉圈"], ["绝赞段", "絕讚段"], ["扫键", "掃鍵"], ["一笔画", "一筆畫"],
  ["诈称谱", "詐稱譜"], ["星星谱", "星星譜"], ["键盘谱", "鍵盤譜"], ["底力谱", "底力譜"],
  ["纵连", "縱連"], ["爆发", "爆發"], ["拆弹", "拆彈"], ["体力谱", "體力譜"],
]);

// DXRating supplies Chinese, Japanese and English. IDs stay stable across locales.
export function chartTagName(tag: ChartTag, locale: Locale) {
  if (locale === "zht") return traditionalTags.get(tag.zh) ?? tag.zh;
  if (locale === "zh") return tag.zh;
  return locale === "ja" ? tag.ja : tag.en;
}

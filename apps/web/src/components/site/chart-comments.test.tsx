import { expect, test } from "bun:test";

import { getChartCommentsLanguage } from "@/components/site/chart-comments";

test("Artalk uses bundled languages and loads only the existing Japanese pack", () => {
  for (const [locale, lang] of [
    ["zh", "zh-CN"], ["en", "en"], ["zht", "zh-CN"], ["id", "en"],
    ["vi", "en"], ["ko", "en"], ["ms", "en"], ["fil", "en"],
  ] as const) {
    expect(getChartCommentsLanguage(locale)).toEqual({ lang });
  }
  expect(getChartCommentsLanguage("ja")).toEqual({
    lang: "ja",
    src: "https://artalk.saop.cc/dist/i18n/ja.js",
  });
});

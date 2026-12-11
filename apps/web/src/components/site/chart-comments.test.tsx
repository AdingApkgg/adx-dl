import { expect, test } from "bun:test";

import { getChartCommentsLanguage } from "@/components/site/chart-comments";

test("Artalk uses bundled languages or loads the matching official pack", () => {
  expect(getChartCommentsLanguage("zh")).toEqual({ lang: "zh-CN" });
  expect(getChartCommentsLanguage("en")).toEqual({ lang: "en" });
  for (const [locale, lang] of [["ja", "ja"], ["zht", "zh-TW"], ["ko", "ko"]] as const) {
    expect(getChartCommentsLanguage(locale)).toEqual({
      lang,
      src: `https://artalk.saop.cc/dist/i18n/${lang}.js`,
    });
  }
});

test("Artalk receives a full local dictionary for languages absent upstream", () => {
  for (const [locale, editorHint] of [
    ["id", "Tulis komentar"], ["vi", "Viết bình luận"],
    ["ms", "Tulis komen"], ["fil", "Mag-iwan ng komento"],
  ] as const) {
    const language = getChartCommentsLanguage(locale);
    expect(language.lang).toBe(locale);
    expect(language).not.toHaveProperty("src");
    const messages = language.dictionary;
    if (!messages) throw new Error(`Missing Artalk dictionary for ${locale}`);
    expect(Object.keys(messages)).toHaveLength(96);
    expect(messages.placeholder).toBe(editorHint);
    expect(messages.counter).toContain("{count}");
    expect(messages.waitSeconds).toContain("{seconds}");
    expect(messages.accountMergeConfirm).toContain("{id}");
    expect(messages.updateMsg).toContain("{name}");
    expect(messages.openName).toContain("{name}");
  }
});

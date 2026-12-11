import { describe, expect, test } from "bun:test";

import { astroDxDownloadUrl, wikiHrefLang, wikiInstallUrl, wikiUrl } from "@/lib/resource-links";

describe("resource links", () => {
  test("routes wiki pages through their locale segments", () => {
    expect(wikiUrl("zh")).toBe("https://wiki.astrodx.com/cn");
    expect(wikiUrl("en")).toBe("https://wiki.astrodx.com/en");
    expect(wikiUrl("ja")).toBe("https://wiki.astrodx.com/jp");
  });

  test("uses real wiki translations and declares the target language, not the route code", () => {
    for (const [locale, fallback, lang] of [
      ["zh", "zh", "zh-CN"], ["ja", "ja", "ja"], ["zht", "zh", "zh-CN"],
      ["id", "en", "en"], ["vi", "en", "en"], ["ko", "en", "en"],
      ["ms", "en", "en"], ["fil", "en", "en"],
    ] as const) {
      expect(wikiUrl(locale)).toBe(wikiUrl(fallback));
      expect(astroDxDownloadUrl(locale)).toBe(astroDxDownloadUrl(fallback));
      expect(wikiInstallUrl(locale, "android")).toBe(`${wikiUrl(fallback)}/install/android`);
      expect(wikiInstallUrl(locale, "ios")).toBe(`${wikiUrl(fallback)}/install/ios`);
      expect(wikiHrefLang(locale)).toBe(lang);
    }
  });

  test("links each locale to a real game-download section", () => {
    expect(astroDxDownloadUrl("zh")).toBe(
      "https://wiki.astrodx.com/cn#%E4%B8%8B%E8%BD%BD%E6%B8%B8%E6%88%8F"
    );
    expect(astroDxDownloadUrl("en")).toBe(
      "https://wiki.astrodx.com/en#get-the-game"
    );
    expect(astroDxDownloadUrl("ja")).toBe(
      "https://wiki.astrodx.com/jp#%E8%AD%9C%E9%9D%A2%E3%81%AE%E5%85%A5%E3%82%8C%E6%96%B9"
    );
  });
});

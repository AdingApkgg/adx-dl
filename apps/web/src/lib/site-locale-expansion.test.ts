import { describe, expect, test } from "bun:test";
import * as i18n from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/page-metadata";
import {
  buildLocalizedDetailStaticParams,
  generatePrefixedLocaleParams,
} from "../app/[locale]/route-locale";

const prefixed = ["en", "ja", "zht", "id", "vi", "ko", "ms", "fil"] as const;

const expectedLanguages = {
  "x-default": "/guide",
  "zh-CN": "/guide",
  en: "/en/guide",
  ja: "/ja/guide",
  "zh-Hant": "/zht/guide",
  id: "/id/guide",
  vi: "/vi/guide",
  ko: "/ko/guide",
  ms: "/ms/guide",
  fil: "/fil/guide",
};

describe("expanded site languages", () => {
  test("exports every localized route and detail without moving default Chinese", () => {
    expect(generatePrefixedLocaleParams()).toEqual(prefixed.map((locale) => ({ locale })));
    expect(buildLocalizedDetailStaticParams(["sample-song"])).toEqual(
      prefixed.map((locale) => ({ locale, slug: "sample-song" }))
    );
    expect(i18n.buildLocalePath("/zht/guide", "zh")).toBe("/guide");
    expect(i18n.switchLocale("/ja/charts/sample-song", "zht")).toBe("/zht/charts/sample-song");
    expect(i18n.isSupportedLocale("zh-hant")).toBe(false);
  });

  test("uses a custom URL slug but standard language tags in HTML and SEO", () => {
    expect(i18n.getHtmlLang("zht")).toBe("zh-Hant");
    expect(i18n.getHtmlLang("zh")).toBe("zh-CN");
    const metadata = buildPageMetadata({
      locale: i18n.normalizeLocale("zht"),
      pathname: "/guide",
      title: "安裝指南",
      description: "如何安裝 AstroDX",
      keywords: [],
    });
    expect(metadata.alternates?.canonical).toBe("https://adxdls.saop.cc/zht/guide");
    expect(metadata.alternates?.languages).toEqual(expectedLanguages);
    expect(metadata.openGraph?.locale).toBe("zh_TW");
  });

  test("detects the visitor's browser tag without treating 'zht' as a web language tag", () => {
    const match = i18n.getBrowserLocale;
    expect(match("zh-Hant-TW")).toBe("zht");
    expect(match("zh-HK")).toBe("zht");
    expect(match("zh-MO")).toBe("zht");
    expect(match("zh-Hans-TW")).toBe("zh");
    expect(match("zh-CN")).toBe("zh");
    expect(match("en-GB")).toBe("en");
    expect(match("JA-jp")).toBe("ja");
    expect(match("id-ID")).toBe("id");
    expect(match("vi-VN")).toBe("vi");
    expect(match("ko-KR")).toBe("ko");
    expect(match("ms-MY")).toBe("ms");
    expect(match("fil-PH")).toBe("fil");
    expect(match("tl-PH")).toBe("fil");
    expect(match("zht")).toBeNull();
    expect(match("eng")).toBeNull();
  });

  test("provides distinct primary copy for every language", () => {
    const all = ["zh", ...prefixed].map(i18n.getDictionary);
    expect(new Set(all.map((dictionary) => dictionary.localeBanner.continueIn)).size).toBe(9);
    expect(new Set(all.map((dictionary) => dictionary.seo.home)).size).toBe(9);
    expect(new Set(all.map((dictionary) => dictionary.downloads.sourcePicker.label)).size).toBe(9);
  });
});

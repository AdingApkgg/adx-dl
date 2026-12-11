import { spawnSync } from "node:child_process";
import { describe, expect, test } from "bun:test";

const origins = {
  zh: "https://zh.example.test",
  en: "https://en.example.test",
  ja: "https://ja.example.test",
  zht: "https://zht.example.test",
  id: "https://id.example.test",
  vi: "https://vi.example.test",
  ko: "https://ko.example.test",
  ms: "https://ms.example.test",
  fil: "https://fil.example.test",
};

function runInBuildMode(locale: string, siteUrls = JSON.stringify(origins)) {
  return spawnSync(process.execPath, ["-e", `
      import { buildLocaleNavigationHref } from "./src/lib/site-url";
      import { getLocaleFromPath, buildLocalePath } from "./src/lib/i18n";
      import { buildHomePageMetadata } from "./src/lib/page-metadata";
      import { getSitemapShard } from "./src/lib/sitemap";
      import { GET as getKnowledgeCard } from "./src/app/llms.txt/route";
      const sitemap = await getSitemapShard(0);
      const metadata = buildHomePageMetadata("zht");
      console.log(JSON.stringify({
        canonical: metadata.alternates.canonical,
        metadataAlternates: metadata.alternates.languages,
        sitemapFirst: sitemap[0],
        sitemapOwnHostOnly: sitemap.every((entry) => entry.url.startsWith("https://zht.example.test/")),
        localHref: buildLocaleNavigationHref("/charts/青", "zht"),
        remoteHref: buildLocaleNavigationHref("/charts/青", "ja"),
        ordinarySiteLink: buildLocalePath("/charts/青", "zht"),
        localeFromDeepLink: getLocaleFromPath("/charts/青"),
        knowledgeCard: await (await getKnowledgeCard()).text(),
      }));
    `], {
    cwd: new URL("../../", import.meta.url).pathname,
    env: {
      ...process.env,
      NEXT_PUBLIC_INOTE_LOCALE: locale,
      NEXT_PUBLIC_INOTE_SITE_URLS: siteUrls,
      NEXT_PUBLIC_SITE_URL: "https://unified.example.test",
    },
  });
}

describe("independent Pages build URLs", () => {
  test("a Traditional Chinese site owns only Traditional Chinese URLs and links to translations wherever they are hosted", () => {
    const result = runInBuildMode("zht");
    expect(result.stderr.toString()).toBe("");
    expect(result.status).toBe(0);
    const data = JSON.parse(result.stdout.toString());
    expect(data.canonical).toBe("https://zht.example.test/");
    const expectedAlternates = {
      "x-default": "https://zh.example.test/",
      "zh-CN": "https://zh.example.test/",
      en: "https://en.example.test/",
      ja: "https://ja.example.test/",
      "zh-Hant": "https://zht.example.test/",
      id: "https://id.example.test/",
      vi: "https://vi.example.test/",
      ko: "https://ko.example.test/",
      ms: "https://ms.example.test/",
      fil: "https://fil.example.test/",
    };
    expect(data.metadataAlternates).toEqual(expectedAlternates);
    expect(data.sitemapFirst.url).toBe("https://zht.example.test/");
    expect(data.sitemapFirst.alternates.languages).toEqual(expectedAlternates);
    expect(data.sitemapOwnHostOnly).toBe(true);
    expect(data.localHref).toBe("/charts/青");
    expect(data.remoteHref).toBe("https://ja.example.test/charts/青");
    expect(data.ordinarySiteLink).toBe("/charts/青");
    expect(data.localeFromDeepLink).toBe("zht");
    expect(data.knowledgeCard).toContain("- Browse charts: https://zht.example.test/charts\n");
    expect(data.knowledgeCard).toContain("- 日本語: https://ja.example.test/\n");
    expect(data.knowledgeCard).not.toContain("https://zht.example.test/en");
  });

  test("the unified site keeps same-origin language paths and canonical URLs", () => {
    const result = runInBuildMode("", "");
    expect(result.stderr.toString()).toBe("");
    expect(result.status).toBe(0);
    const data = JSON.parse(result.stdout.toString());
    expect(data.canonical).toBe("https://unified.example.test/zht");
    expect(data.metadataAlternates["zh-Hant"]).toBe("/zht");
    expect(data.sitemapFirst.url).toBe("https://unified.example.test/");
    expect(data.remoteHref).toBe("/ja/charts/青");
    expect(data.knowledgeCard).toContain("- 日本語: https://unified.example.test/ja\n");
  });

  test("invalid deployments fail closed instead of publishing links to a different site", () => {
    const wrongLocale = runInBuildMode("zh-hant");
    expect(wrongLocale.status).not.toBe(0);
    expect(wrongLocale.stderr.toString()).toContain("NEXT_PUBLIC_INOTE_LOCALE");

    for (const invalid of ["", JSON.stringify({ ...origins, ja: origins.en }), JSON.stringify({ ...origins, ja: "https://ja.example.test/inote-ja" })]) {
      const result = runInBuildMode("zht", invalid);
      expect(result.status).not.toBe(0);
      expect(result.stderr.toString()).toContain("NEXT_PUBLIC_INOTE_SITE_URLS");
    }
  });
});

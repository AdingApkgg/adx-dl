import type { Metadata } from "next";
import { describe, expect, mock, test } from "bun:test";

import { buildChartDescription, type CatalogEntry } from "@/lib/catalog-shared";

function buildEntry(index: number, overrides: Partial<CatalogEntry> = {}): CatalogEntry {
  const entryId = overrides.id ?? `song-${index}`;
  const slug = entryId;

  return {
    id: entryId,
    slug,
    remote_dir_name: entryId,
    title: `曲目 ${index}`,
    title_en: `Song ${index}`,
    artist: `歌手 ${index}`,
    artist_en: `Artist ${index}`,
    category: "Official",
    subcategory: index % 2 === 0 ? "舞萌DX 2024" : "舞萌DX 2025",
    source_archive: `archive-${index}.adx`,
    source_folder: `folder-${index}`,
    version: `Ver.${index}`,
    genre: "Anime",
    cabinet: "DX",
    short_id: `S${index}`,
    bpm: 120 + index,
    offset: null,
    download_mode: index % 3 === 0 ? "mixed" : "onsite",
    download_url: `https://downloads.example.com/song-${index}.zip`,
    source_url: `https://source.example.com/song-${index}`,
    license_note: `license-${index}`,
    files: {
      maidata: `maidata-${index}.txt`,
      maidata_dx: `maidata-dx-${index}.txt`,
      audio: `audio-${index}.mp3`,
      background: `background-${index}.png`,
      pv: `pv-${index}.mp4`,
    },
    assets: {
      has_audio: true,
      has_background: index % 2 === 0,
      has_pv: index % 3 === 0,
      has_dx_chart: true,
    },
    media: {
      entry_base_url: `/covers/${slug}`,
      cover_url: `/covers/${slug}/bg.jpg`,
      audio_url: `/covers/${slug}/track.mp3`,
      pv_url: index % 3 === 0 ? `/covers/${slug}/pv.mp4` : "",
    },
    difficulties: [
      { slot: 0, level: "12+", designer: `Designer ${index}` },
      { slot: 1, level: "13", designer: `CoDesigner ${index}` },
    ],
    imported_at: `2026-06-${String(index).padStart(2, "0")}T12:00:00.000Z`,
    ...overrides,
  };
}

const entries = [
  ...Array.from({ length: 4 }, (_, index) => buildEntry(index + 1)),
  buildEntry(5, {
    id: "remote-song-5",
    remote_dir_name: "remote-song-5",
    title: "远端曲目 5",
    title_en: "Remote Song 5",
    artist: "远端歌手 5",
    artist_en: "Remote Artist 5",
    category: "Remote",
    subcategory: "legacy-remote-subcategory",
    version: "maimai DX PRiSM",
    cabinet: "DX",
  }),
];

mock.module("@/lib/catalog", () => ({
  readCatalog: async () => ({
    generated_at: "2026-06-12T00:00:00.000Z",
    total_entries: entries.length,
    categories: {
      Official: ["舞萌DX 2024", "舞萌DX 2025"],
      Remote: ["maimai DX PRiSM / DX"],
    },
    entries,
  }),
  readCatalogEntries: async () => entries,
  readEntryById: async (id: string) => entries.find((entry) => entry.id === id),
  readEntryByRouteSlug: async (slug: string) =>
    entries.find((entry) => entry.slug === slug),
  readRelatedEntries: async () => [],
  readRouteSlugs: async () => entries.map((entry) => entry.slug!),
  readCanonicalSlugs: async () => entries.map((entry) => entry.slug!),
  readVersionGroups: async () => [
    { slug: "maimai-dx-prism", name: "maimai DX PRiSM", imageIndex: 23, count: 1 },
  ],
  readVersionGroup: async (routeId: string) =>
    routeId === "23"
      ? { name: "maimai DX PRiSM", slug: "maimai-dx-prism", imageIndex: 23, entries }
      : undefined,
  readVersionRouteIds: async () => ["23"],
  readPackableAliasIndex: async () => ({}),
}));

function expectLocalizedAlternates(
  metadata: Metadata,
  canonical: string,
  expected: {
    title: string;
    description: string;
    keywords: string[];
  },
  image?: { url: string; alt: string }
) {
  const basePath = canonical.replace(/^\/(en|ja)(?=\/|$)/, "") || "/";
  const suffix = basePath === "/" ? "" : basePath;
  const absoluteCanonical = `https://adxdls.saop.cc${canonical === "/" ? "" : canonical}`;
  // The title suffix and og:site_name now follow the page's own locale.
  const expectedSiteName = canonical.startsWith("/en")
    ? "INOTE Chart Archive"
    : canonical.startsWith("/ja")
      ? "INOTE 譜面アーカイブ"
      : "INOTE 谱面资源";
  const fullTitle = `${expected.title} | ${expectedSiteName}`;
  const expectedImage = image ?? {
    url: "https://adxdls.saop.cc/opengraph-image.png",
    alt: fullTitle,
  };

  expect(metadata.metadataBase?.toString()).toBe("https://adxdls.saop.cc/");
  expect(metadata.keywords).toEqual(expected.keywords);
  expect(metadata.robots).toMatchObject({
    index: true,
    follow: true,
  });
  expect(metadata.alternates?.canonical).toBe(absoluteCanonical);
  expect(metadata.alternates?.languages).toEqual({
    "x-default": basePath,
    "zh-CN": basePath,
    en: `/en${suffix}`,
    ja: `/ja${suffix}`,
    "zh-Hant": `/zht${suffix}`,
    id: `/id${suffix}`,
    vi: `/vi${suffix}`,
    ko: `/ko${suffix}`,
    ms: `/ms${suffix}`,
    fil: `/fil${suffix}`,
  });
  expect(metadata.openGraph).toMatchObject({
    title: fullTitle,
    description: expected.description,
    url: absoluteCanonical,
    siteName: expectedSiteName,
  });
  expect(metadata.openGraph?.images).toEqual([expectedImage]);
  expect(metadata.twitter).toMatchObject({
    title: fullTitle,
    description: expected.description,
  });
  expect(metadata.twitter?.images).toEqual([expectedImage]);
}

describe("route metadata", () => {
  test("default zh pages expose static metadata with alternates", async () => {
    const homeModule = await import("./(default)/page");
    const chartsModule = await import("./(default)/charts/page");

    expect(homeModule.metadata?.title).toBe("INOTE 谱面资料站与下载入口 | INOTE 谱面资源");
    expect(homeModule.metadata?.description).toBe(
      "INOTE 谱面资源是一个非官方的 AstroDX 谱面资料站，收录大量 maimai 风格谱面，提供曲目元数据、封面、难度定数与 BPM 等信息，支持按 maimai DX 版本与分类浏览、关键字搜索、在线预览谱面并一键下载导入 AstroDX 模拟器。"
    );
    expectLocalizedAlternates(
      homeModule.metadata ?? {},
      "/",
      {
        title: "INOTE 谱面资料站与下载入口",
        description: "INOTE 谱面资源是一个非官方的 AstroDX 谱面资料站，收录大量 maimai 风格谱面，提供曲目元数据、封面、难度定数与 BPM 等信息，支持按 maimai DX 版本与分类浏览、关键字搜索、在线预览谱面并一键下载导入 AstroDX 模拟器。",
        keywords: ["AstroDX", "INOTE 谱面资源", "谱面资料站", "下载入口", "目录索引"],
      },
      {
        url: "https://adxdls.saop.cc/opengraph-home-v2.png",
        alt: "INOTE 谱面资料站与下载入口 | INOTE 谱面资源",
      }
    );

    expect(chartsModule.metadata?.title).toBe("INOTE 谱面浏览与下载目录 | INOTE 谱面资源");
    expect(chartsModule.metadata?.description).toBe(
      "浏览本站收录的全部 AstroDX 谱面，可按 maimai DX 版本分支、谱面分类与显示语言筛选，每首曲目均提供封面、难度等级、谱面定数与 BPM 等信息，支持在线预览并下载导入 AstroDX 模拟器。"
    );
    expectLocalizedAlternates(chartsModule.metadata ?? {}, "/charts", {
      title: "INOTE 谱面浏览与下载目录",
      description: "浏览本站收录的全部 AstroDX 谱面，可按 maimai DX 版本分支、谱面分类与显示语言筛选，每首曲目均提供封面、难度等级、谱面定数与 BPM 等信息，支持在线预览并下载导入 AstroDX 模拟器。",
      keywords: ["AstroDX", "INOTE 谱面资源", "浏览曲目", "分类筛选", "显示语言"],
    });
  });

  test("localized en and ja pages generate locale aware metadata with alternates", async () => {
    const homeModule = await import("./[locale]/page");
    const chartsModule = await import("./[locale]/charts/page");

    const enHomeMetadata = await homeModule.generateMetadata?.({
      params: Promise.resolve({ locale: "en" }),
    });
    const enChartsMetadata = await chartsModule.generateMetadata?.({
      params: Promise.resolve({ locale: "en" }),
    });

    expect(enHomeMetadata?.title).toBe(
      "INOTE Chart Archive, Browser and Download Portal | INOTE Chart Archive"
    );
    expect(enHomeMetadata?.description).toBe(
      "An unofficial AstroDX archive of maimai-style charts — per-song metadata, cover art, difficulty constants and BPM. Browse, search, preview and download."
    );
    expectLocalizedAlternates(
      enHomeMetadata ?? {},
      "/en",
      {
        title: "INOTE Chart Archive, Browser and Download Portal",
        description:
          "An unofficial AstroDX archive of maimai-style charts — per-song metadata, cover art, difficulty constants and BPM. Browse, search, preview and download.",
        keywords: ["AstroDX", "INOTE Chart Archive", "chart archive", "downloads", "catalog index"],
      },
      {
        url: "https://adxdls.saop.cc/opengraph-home-v2.png",
        alt: "INOTE Chart Archive, Browser and Download Portal | INOTE Chart Archive",
      }
    );

    expect(enChartsMetadata?.title).toBe(
      "INOTE Chart Browser and Download Catalog | INOTE Chart Archive"
    );
    expect(enChartsMetadata?.description).toBe(
      "Browse the AstroDX chart catalog by maimai DX version, category and language, with cover art, difficulty levels, constants and BPM to preview and download."
    );
    expectLocalizedAlternates(enChartsMetadata ?? {}, "/en/charts", {
      title: "INOTE Chart Browser and Download Catalog",
      description: "Browse the AstroDX chart catalog by maimai DX version, category and language, with cover art, difficulty levels, constants and BPM to preview and download.",
      keywords: ["AstroDX", "INOTE Chart Archive", "browse charts", "category filter", "display language"],
    });
  });

  test("chart detail pages generate localized metadata with cross-locale alternates", async () => {
    const detailModule = await import("./(default)/charts/[slug]/page");
    const localizedDetailModule = await import("./[locale]/charts/[slug]/page");

    const zhMetadata = await detailModule.generateMetadata?.({
      params: Promise.resolve({ slug: "song-3" }),
    });
    const enMetadata = await localizedDetailModule.generateMetadata?.({
      params: Promise.resolve({ locale: "en", slug: "song-3" }),
    });

    const entry3 = buildEntry(3);
    const song3Slug = "song-3";
    const song3Cover = `/covers/${song3Slug}/bg.jpg`;
    const zhDescription = buildChartDescription(entry3, "zh");
    const enDescription = buildChartDescription(entry3, "en");

    expect(zhMetadata?.title).toBe("曲目 3 INOTE 谱面资料与下载 | INOTE 谱面资源");
    expect(zhMetadata?.description).toBe(zhDescription);
    expectLocalizedAlternates(
      zhMetadata ?? {},
      `/charts/${song3Slug}`,
      {
        title: "曲目 3 INOTE 谱面资料与下载",
        description: zhDescription,
        keywords: ["AstroDX", "INOTE 谱面资源", "曲目 3", "歌手 3", "舞萌DX 2025", "Anime", "maimai"],
      },
      { url: song3Cover, alt: "曲目 3" }
    );

    expect(enMetadata?.title).toBe(
      "Song 3 INOTE Chart Details and Download | INOTE Chart Archive"
    );
    expect(enMetadata?.description).toBe(enDescription);
    expectLocalizedAlternates(
      enMetadata ?? {},
      `/en/charts/${song3Slug}`,
      {
        title: "Song 3 INOTE Chart Details and Download",
        description: enDescription,
        keywords: ["AstroDX", "INOTE Chart Archive", "Song 3", "Artist 3", "舞萌DX 2025", "Anime", "maimai"],
      },
      { url: song3Cover, alt: "Song 3" }
    );
  });

  test("remote chart detail metadata uses the version and cabinet branch label", async () => {
    const detailModule = await import("./(default)/charts/[slug]/page");
    const localizedDetailModule = await import("./[locale]/charts/[slug]/page");

    const zhMetadata = await detailModule.generateMetadata?.({
      params: Promise.resolve({ slug: "remote-song-5" }),
    });
    const enMetadata = await localizedDetailModule.generateMetadata?.({
      params: Promise.resolve({ locale: "en", slug: "remote-song-5" }),
    });

    const entry5 = buildEntry(5, {
      id: "remote-song-5",
      remote_dir_name: "remote-song-5",
      title: "远端曲目 5",
      title_en: "Remote Song 5",
      artist: "远端歌手 5",
      artist_en: "Remote Artist 5",
      category: "Remote",
      subcategory: "legacy-remote-subcategory",
      version: "maimai DX PRiSM",
      cabinet: "DX",
    });
    const zhDescription = buildChartDescription(entry5, "zh");
    const enDescription = buildChartDescription(entry5, "en");

    // Remote branch label (version / cabinet) must appear in the synthesized prose.
    expect(zhMetadata?.title).toBe("远端曲目 5 INOTE 谱面资料与下载 | INOTE 谱面资源");
    expect(zhMetadata?.description).toBe(zhDescription);
    expect(zhDescription).toContain("maimai DX PRiSM / DX");
    expect(enMetadata?.title).toBe(
      "Remote Song 5 INOTE Chart Details and Download | INOTE Chart Archive"
    );
    expect(enMetadata?.description).toBe(enDescription);
    expect(zhMetadata?.openGraph).toMatchObject({
      title: "远端曲目 5 INOTE 谱面资料与下载 | INOTE 谱面资源",
      description: zhDescription,
      url: `https://adxdls.saop.cc/charts/remote-song-5`,
      siteName: "INOTE 谱面资源",
    });
    expect(enMetadata?.twitter).toMatchObject({
      title: "Remote Song 5 INOTE Chart Details and Download | INOTE Chart Archive",
      description: enDescription,
    });
  });
});

describe("metadata files", () => {
  test("sitemap exposes localized static routes and chart detail alternates", async () => {
    const { getSitemapShard } = await import("@/lib/sitemap");

    // Sharded now: shard 0 holds the static routes and the first charts;
    // the tiny test catalog fits entirely in one shard.
    const sitemap = await getSitemapShard(0);

    expect(sitemap).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          url: "https://adxdls.saop.cc/",
          alternates: {
            languages: {
              "x-default": "https://adxdls.saop.cc/",
              "zh-CN": "https://adxdls.saop.cc/",
              en: "https://adxdls.saop.cc/en",
              ja: "https://adxdls.saop.cc/ja",
              "zh-Hant": "https://adxdls.saop.cc/zht",
              id: "https://adxdls.saop.cc/id",
              vi: "https://adxdls.saop.cc/vi",
              ko: "https://adxdls.saop.cc/ko",
              ms: "https://adxdls.saop.cc/ms",
              fil: "https://adxdls.saop.cc/fil",
            },
          },
        }),
        expect.objectContaining({
          url: "https://adxdls.saop.cc/charts",
          alternates: {
            languages: {
              "x-default": "https://adxdls.saop.cc/charts",
              "zh-CN": "https://adxdls.saop.cc/charts",
              en: "https://adxdls.saop.cc/en/charts",
              ja: "https://adxdls.saop.cc/ja/charts",
              "zh-Hant": "https://adxdls.saop.cc/zht/charts",
              id: "https://adxdls.saop.cc/id/charts",
              vi: "https://adxdls.saop.cc/vi/charts",
              ko: "https://adxdls.saop.cc/ko/charts",
              ms: "https://adxdls.saop.cc/ms/charts",
              fil: "https://adxdls.saop.cc/fil/charts",
            },
          },
        }),
        expect.objectContaining({
          url: `https://adxdls.saop.cc/charts/song-3`,
          alternates: {
            languages: {
              "x-default": `https://adxdls.saop.cc/charts/song-3`,
              "zh-CN": `https://adxdls.saop.cc/charts/song-3`,
              en: `https://adxdls.saop.cc/en/charts/song-3`,
              ja: `https://adxdls.saop.cc/ja/charts/song-3`,
              "zh-Hant": `https://adxdls.saop.cc/zht/charts/song-3`,
              id: `https://adxdls.saop.cc/id/charts/song-3`,
              vi: `https://adxdls.saop.cc/vi/charts/song-3`,
              ko: `https://adxdls.saop.cc/ko/charts/song-3`,
              ms: `https://adxdls.saop.cc/ms/charts/song-3`,
              fil: `https://adxdls.saop.cc/fil/charts/song-3`,
            },
          },
        }),
      ])
    );
    expect(sitemap.some((entry) => /\/versions\/[^/]+$/.test(entry.url))).toBe(false);
  });

  test("robots publishes the sitemap URL and allow rules (incl. AI crawlers)", async () => {
    const robotsModule = await import("./robots").catch(() => null);

    expect(robotsModule).not.toBeNull();

    const robots = (
      typeof robotsModule?.default === "function" ? robotsModule.default() : robotsModule?.default
    ) as
      | {
          rules?: Array<{ userAgent?: string | string[]; allow?: string | string[] }>;
          sitemap?: string;
          host?: string;
        }
      | undefined;

    expect(robots?.sitemap).toBe("https://adxdls.saop.cc/sitemap.xml");
    expect(robots?.host).toBe("https://adxdls.saop.cc");
    expect(Array.isArray(robots?.rules)).toBe(true);
    expect(robots?.rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userAgent: "*", allow: "/" }),
      ])
    );
    // An explicit AI/answer-engine crawler must be present and allowed.
    const agents = (robots?.rules ?? []).flatMap((rule) =>
      Array.isArray(rule.userAgent) ? rule.userAgent : [rule.userAgent]
    );
    expect(agents).toContain("GPTBot");
  });
});


test("preview pages have independent canonicals and localized search metadata", async () => {
  const route = await import("./(default)/preview/[slug]/page");
  const localized = await import("./[locale]/preview/[slug]/page");
  const zh = await route.generateMetadata({ params: Promise.resolve({ slug: "song-1" }) });
  const en = await localized.generateMetadata({ params: Promise.resolve({ locale: "en", slug: "song-1" }) });
  expect(zh.title).toContain("谱面预览");
  expect(en.title).toContain("Chart Preview");
  expect(zh.alternates?.canonical).toBe("https://adxdls.saop.cc/preview/song-1");
  expect(en.alternates?.canonical).toBe("https://adxdls.saop.cc/en/preview/song-1");
  expect(zh.alternates?.languages?.en).toBe("/en/preview/song-1");
  const { buildAllSitemapEntries } = await import("@/lib/sitemap");
  const sitemap = await buildAllSitemapEntries();
  expect(sitemap.some((item) => item.url === "https://adxdls.saop.cc/preview/song-1")).toBe(true);
});

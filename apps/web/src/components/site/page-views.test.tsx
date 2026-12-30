import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

// The home hero search box is a client component that calls useRouter; stub the
// navigation hooks so the server-rendered markup tests have a router context.
mock.module("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import {
  ChartDetailPageView,
  ChartsPageView,
  HomePageView,
} from "@/components/site/page-views";
import { getChartPreviewAssets } from "@/components/site/chart-detail-actions";
import type { Catalog } from "@/lib/catalog-shared";
import { toCatalogCardEntry, type CatalogEntry } from "@/lib/catalog-shared";
import { getDictionary, locales } from "@/lib/i18n";
import { chartSource } from "@/lib/chart-source";
import { sourceCopy } from "@/lib/chart-source-copy";

function buildEntry(overrides: Partial<CatalogEntry> = {}): CatalogEntry {
  const entryId = overrides.id ?? "song-1";
  const slug = entryId;

  return {
    id: entryId,
    slug,
    remote_dir_name: entryId,
    title: "曲目 1",
    title_en: "Song 1",
    artist: "歌手 1",
    artist_en: "Artist 1",
    category: "Official",
    subcategory: "舞萌DX 2025",
    source_archive: "archive-1.adx",
    source_folder: "folder-1",
    version: "Ver.1",
    genre: "Anime",
    cabinet: "DX",
    short_id: "S1",
    bpm: 121,
    offset: null,
    download_mode: "mixed",
    download_url: "https://downloads.example.com/song-1.zip",
    source_url: "https://source.example.com/song-1",
    license_note: "license-1",
    files: {
      maidata: "maidata-1.txt",
      maidata_dx: "maidata-dx-1.txt",
      audio: "audio-1.mp3",
      background: "background-1.png",
      pv: "pv-1.mp4",
    },
    assets: {
      has_audio: true,
      has_background: true,
      has_pv: true,
      has_dx_chart: true,
    },
    media: {
      entry_base_url: `/covers/${slug}`,
      cover_url: `/covers/${slug}/bg.jpg`,
      audio_url: `/covers/${slug}/track.mp3`,
      pv_url: `/covers/${slug}/pv.mp4`,
    },
    difficulties: [{ slot: 0, level: "12+", designer: "Designer 1" }],
    imported_at: "2026-06-12T12:00:00.000Z",
    ...overrides,
  };
}

function buildCatalog(entries: CatalogEntry[], categories: Catalog["categories"]): Catalog {
  return {
    generated_at: "2026-06-12T12:00:00.000Z",
    total_entries: entries.length,
    categories,
    entries,
  };
}

describe("page views locale-driven content", () => {
  test("home and chart detail declare the actual language of external guides", () => {
    const entry = buildEntry();
    const catalog = buildCatalog([entry], { Official: ["Ver.1"] });
    for (const [locale, wikiLang] of [["zht", "zh-CN"], ["vi", "en"], ["ja", "ja"]] as const) {
      const home = renderToStaticMarkup(<HomePageView catalog={catalog} locale={locale} />);
      const detail = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale={locale} />);
      const links = (html: string, host: string) => (html.match(/<a\b[^>]*>/g) ?? []).filter((tag) => tag.includes(`https://${host}/`));
      expect(links(home, "wiki.astrodx.com")).toEqual([
        expect.stringContaining(`hrefLang="${wikiLang}"`),
      ]);
      expect(links(home, "www.bilibili.com")).toEqual([
        expect.stringContaining('hrefLang="zh-CN"'), expect.stringContaining('hrefLang="zh-CN"'),
      ]);
      expect(links(detail, "www.bilibili.com")).toEqual([expect.stringContaining('hrefLang="zh-CN"')]);
    }
  });
  test("detail and related artwork remain complete instead of crop-to-fill", () => {
    const entry = buildEntry();
    const related = buildEntry({ id: "related", title: "Related", media: { ...entry.media, cover_url: "/covers/related/bg.jpg" } });
    const html = renderToStaticMarkup(<ChartDetailPageView entry={entry} related={[related]} locale="en" />);
    const artwork = [...html.matchAll(/<img\b[^>]*>/g)].map((match) => match[0]).filter((tag) => tag.includes('/covers/song-1/bg.jpg') || tag.includes('/covers/related/bg.jpg'));
    expect(artwork.length).toBeGreaterThanOrEqual(2);
    for (const tag of artwork) {
      expect(tag).toContain("object-contain");
      expect(tag).not.toContain("group-hover:scale-");
    }
  });

  test("detail separates the main download task from secondary actions in every locale", () => {
    for (const locale of ["zh", "en", "ja"] as const) {
      const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} locale={locale} />);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      const download = html.indexOf('data-download-panel');
      const secondary = html.indexOf('data-detail-secondary-actions');
      expect(download).toBeGreaterThan(0);
      expect(secondary).toBeGreaterThan(download);
      expect(html).toContain('data-chart-description');
      expect(html).toContain(getDictionary(locale).detail.downloadSection);
    }
  });

  test("all locales render credits inside the download card before its heading", () => {
    const source = chartSource("12065", [
      "&optimai_metadata_transcriber=hapi米,黄金地砖",
      "&chart_convert_tool=Optimai by SimaiHub Dev Team",
      "&chart_publisher=SimaiHub",
      "&chart_publisher_url=https://simaihub.dev/",
    ].join("\n"));
    for (const locale of locales) {
      const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} locale={locale} source={source} />);
      const card = html.indexOf("data-download-panel");
      const start = html.indexOf("data-chart-source");
      const heading = html.indexOf("<h2", card);
      expect(card).toBeGreaterThan(html.indexOf("<h1"));
      expect(start).toBeGreaterThan(card);
      expect(heading).toBeGreaterThan(start);
      expect(heading).toBeLessThan(html.indexOf("data-detail-secondary-actions"));
      expect(html.match(/data-chart-source/g)).toHaveLength(1);
      const credits = html.slice(start, heading);
      expect(credits).toContain(sourceCopy[locale].archive);
      expect(credits).toContain('href="https://simaihub.dev/music/12065"');
      expect(credits).toContain('href="https://space.bilibili.com/627118098"');
      expect(credits).toMatch(/maimai.*hapi米.*黄金地砖.*Optimai.*SimaiHub.*iNote/);
      expect(credits).not.toContain(sourceCopy[locale].publisher);
      expect(html.slice(html.indexOf("data-detail-secondary-actions"))).not.toContain(sourceCopy[locale].title);
    }
  });

  test("every import path uses the same inline source chain", () => {
    for (const [id, archive] of [
      ["8", "astrodx-charts"],
      ["10", "OneCat"],
      ["110429", "AWMC-MaiArchive"],
      ["100022", "Maicharts-in-Zip"],
      ["1154", "mai-chart-collection"],
      ["12065", "SimaiHub"],
    ]) {
      const source = chartSource(id, "");
      const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry({ id })} source={source} />);
      const credits = html.slice(html.indexOf("data-chart-source"), html.indexOf("<h2", html.indexOf("data-download-panel")));
      expect(credits).toContain("数据来源");
      expect(credits).toContain(archive);
      expect(credits).not.toContain("<details");
      expect(credits).not.toContain("<button");
      expect(credits.indexOf("maimai")).toBeLessThan(credits.indexOf(archive));
      expect(credits.indexOf(archive)).toBeLessThan(credits.indexOf("iNote"));
    }
  });

  test("a credited publisher and the distribution site both remain visible", () => {
    const source = chartSource("525", "&ChartPublisher=黄金地砖-bilibili");
    const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} source={source} />);
    expect(html.slice(html.indexOf("data-chart-source"), html.indexOf("<h2", html.indexOf("data-download-panel")))).toMatch(
      /发布者.*黄金地砖-bilibili.*数据来源.*SimaiHub/
    );
    const unknown = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} source={chartSource("999999", "")} />);
    expect(unknown).toContain("来源未记录");
    expect(unknown).not.toContain("SimaiHub");
  });

  test("detail dictionary exposes localized download status copy", () => {
    const enDetail = getDictionary("en").detail;
    const jaDetail = getDictionary("ja").detail;

    expect(enDetail.downloadPreparing).toBe("Reading directory");
    expect(enDetail.downloadPacking(1, 3)).toBe("Downloading and packing (1/3)");
    expect(enDetail.downloadSuccess).toBe("Download started");
    expect(enDetail.downloadErrorPrefix).toBe("Download failed: ");

    expect(jaDetail.downloadPreparing).toBe("ディレクトリを読み込み中");
    expect(jaDetail.downloadPacking(2, 4)).toBe("ダウンロードして圧縮中（2/4）");
    expect(jaDetail.downloadSuccess).toBe("ダウンロードを開始しました");
    expect(jaDetail.downloadErrorPrefix).toBe("ダウンロード失敗: ");
  });

  test("charts view uses the route locale for copy, detail links, and renders the direct-select filter rows", () => {
    const entry = buildEntry();

    const enHtml = renderToStaticMarkup(<ChartsPageView entries={[entry]} locale="en" />);
    const jaHtml = renderToStaticMarkup(<ChartsPageView entries={[entry]} locale="ja" />);

    expect(enHtml).toContain("Song 1");
    expect(enHtml).toContain("Artist 1");
    expect(enHtml).toContain(`href="/en/charts/song-1"`);
    expect(enHtml).toContain('data-layout="card-grid"');
    expect(enHtml).toContain('alt="Song 1 cover"');
    expect(enHtml).toContain("aspect-square");
    // Filter dimensions live in the collapsed-by-default advanced panel.
    expect(enHtml).toContain("Advanced filters");

    expect(jaHtml).toContain("曲目 1");
    expect(jaHtml).toContain("歌手 1");
    expect(jaHtml).toContain(`href="/ja/charts/song-1"`);
    expect(jaHtml).toContain("詳細フィルター");
  });

  test("detail view uses english fallback fields only for en and original fields for ja", () => {
    const entry = buildEntry();

    const enHtml = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale="en" />);
    const jaHtml = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale="ja" />);

    expect(enHtml).toContain("Song 1");
    expect(enHtml).toContain("Artist 1");
    expect(enHtml).toContain("Chart Metadata");
    expect(enHtml).toContain("Download chart");
    expect(enHtml).toContain('alt="Song 1 cover"');
    expect(enHtml).toContain("/covers/song-1/bg.jpg");

    expect(jaHtml).toContain("曲目 1");
    expect(jaHtml).toContain("歌手 1");
    expect(jaHtml).toContain("譜面情報");
    expect(jaHtml).toContain("譜面をダウンロード");
  });

  test("home and detail views consume remote catalog branch labels from version and cabinet", () => {
    const remoteEntry = buildEntry({
      id: "remote-song-1",
      remote_dir_name: "remote-song-1",
      category: "Remote",
      subcategory: "legacy-remote-subcategory",
      version: "maimai DX PRiSM",
      genreid: 101,
      cabinet: "DX",
      imported_at: "2026-06-13T12:00:00.000Z",
    });
    const catalog = buildCatalog([remoteEntry], {
      Remote: ["maimai DX PRiSM / DX"],
    });

    const homeHtml = renderToStaticMarkup(<HomePageView catalog={catalog} locale="en" />);
    const detailHtml = renderToStaticMarkup(
      <ChartDetailPageView entry={remoteEntry} locale="en" />
    );

    // The home now surfaces the branch label (version + cabinet) on the version
    // tiles and latest-cover cards, not a dedicated "branches" section.
    expect(homeHtml).toContain("maimai DX PRiSM / DX");
    expect(homeHtml).not.toContain("legacy-remote-subcategory");
    expect(homeHtml).toContain('href="/en/charts?version=23"');
    expect(homeHtml).toContain('href="/en/charts?genre=101"');
    expect(homeHtml).toContain("border-sky-500/40");
    expect(homeHtml).toContain("bg-sky-500/12");
    expect(homeHtml).toContain("object-contain");
    expect(homeHtml.match(/<h1/g)?.length).toBe(1);

    expect(detailHtml).toContain("maimai DX PRiSM / DX");
    expect(detailHtml).toContain('href="/en/charts?version=23"');
    expect(detailHtml).not.toContain("legacy-remote-subcategory");
  });

  test("home spotlight exposes three deterministic carousel picks", () => {
    const entries = Array.from({ length: 5 }, (_, index) =>
      buildEntry({
        id: `carousel-song-${index + 1}`,
        title: `轮播曲目 ${index + 1}`,
        media: {
          entry_base_url: `/covers/carousel-song-${index + 1}`,
          cover_url: `/covers/carousel-song-${index + 1}/bg.jpg`,
          audio_url: `/covers/carousel-song-${index + 1}/track.mp3`,
          pv_url: `/covers/carousel-song-${index + 1}/pv.mp4`,
        },
      })
    );
    const html = renderToStaticMarkup(
      <HomePageView catalog={buildCatalog(entries, { Official: ["Ver.1"] })} locale="zh" />
    );

    expect(html).toContain('role="region"');
    expect(html).toContain('aria-roledescription="轮播"');
    expect(html).toContain('aria-label="上一首精选"');
    expect(html).toContain('aria-label="下一首精选"');
    expect(html).toContain('aria-label="暂停自动轮播"');
    expect(html.match(/data-spotlight-picker="true"/g)?.length).toBe(3);
    expect(html.match(/aria-current="true"/g)?.length).toBe(1);
  });

  test("detail view keeps the onsite download action after wiring the client button", () => {
    const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} locale="zh" />);

    expect(html).toContain("下载谱面");
    expect(html).not.toContain('href="https://downloads.example.com/song-1.zip"');
  });

  test("detail view falls back to branded placeholder when cover is missing", () => {
    const baseEntry = buildEntry();
    const entry = {
      ...baseEntry,
      media: {
        ...baseEntry.media,
        cover_url: "",
      },
      assets: {
        ...baseEntry.assets,
        has_background: false,
      },
    };

    const html = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale="zh" />);

    // The branded placeholder is now an accessible image with a localized label.
    expect(html).toContain('role="img"');
    expect(html).toContain("AstroDX 封面占位图");
  });

  test("detail view renders lazy action buttons instead of eager PV and audio players", () => {
    const slug = "song-1";
    const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} locale="zh" />);

    expect(html).toContain("PV 影像");
    expect(html).toContain("谱面预览");
    expect(html).toContain("评论");
    expect(html).not.toContain("<video");
    expect(html).not.toContain(`src="/covers/${slug}/pv.mp4"`);
    expect(html).not.toContain("<audio");
    expect(html).not.toContain(`src="/covers/${slug}/track.mp3"`);
  });

  test("detail preview uses local chart assets plus remote media URLs", () => {
    const entry = buildEntry({
      id: "source-dir-name",
      slug: "11951",
      short_id: "11951",
      files: {
        maidata: "nested/maidata.txt",
        maidata_dx: "nested/maidata-dx.txt",
        audio: "nested/track.mp3",
        background: "nested/bg.png",
        pv: "nested/pv.mp4",
      },
      media: {
        entry_base_url: "https://astrodx-charts.saop.cc/25/11951/",
        cover_url: "https://astrodx-charts.saop.cc/25/11951/bg.png",
        audio_url: "https://astrodx-charts.saop.cc/25/11951/track.mp3",
        pv_url: "https://astrodx-charts.saop.cc/25/11951/pv.mp4",
      },
    });

    expect(getChartPreviewAssets(entry)).toEqual({
      // Only maidata stays same-origin; cover/audio/video come from R2.
      maidataUrl: "/adxcs/11951/maidata.txt",
      coverUrl: "https://astrodx-charts.saop.cc/25/11951/bg.png",
      audioUrl: "https://astrodx-charts.saop.cc/25/11951/track.mp3",
      videoUrl: "https://astrodx-charts.saop.cc/25/11951/pv.mp4",
    });
  });

  test("detail view omits the media action when no audio or PV", () => {
    const base = buildEntry();
    const entry = {
      ...base,
      assets: { ...base.assets, has_pv: false, has_audio: false },
    };

    const html = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale="zh" />);
    const detail = getDictionary("zh").detail;

    expect(html).not.toContain("<video");
    expect(html).not.toContain("<audio");
    expect(html).not.toContain(detail.pvLabel);
    expect(html).not.toContain(detail.previewDescription);
    expect(html).toContain(detail.chartPreview);
  });

  test("regional data stays on the detail while searchable tags travel with cards", () => {
    const entry = buildEntry({
      difficulties: [{
        slot: 5, level: "14.5", designer: "A",
        tags: [
          { id: 1, zh: "错位", ja: "ウミユリ配置", en: "Umiyuri" },
          { id: 3, zh: "转圈", ja: "回転", en: "Spinning" },
        ],
        insights: {
          constants: { jp: 14.7, cn: 14.6 },
          stats: { count: 100, fit: 14.848, average: 95.37, grades: [20, ...Array(12).fill(0), 80], combos: [2, 3, 4, 5, 86] },
        },
      }],
    });
    const html = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale="zh" />);
    for (const text of ["14.5", "14.6", "14.7", "14.85", "95.37%", "SSS+", "80.0%", "连击分布", "错位", "/charts?tag=1"]) {
      expect(html).toContain(text);
    }
    const ja = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale="ja" />);
    expect(ja).toContain("ウミユリ配置");
    expect(ja).toContain("/ja/charts?tag=1");
    const zht = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale="zht" />);
    expect(zht).toContain("轉圈");
    expect(zht).toContain("/zht/charts?tag=3");
    const card = toCatalogCardEntry(entry);
    expect(card.difficulties[0].tags?.[0].id).toBe(1);
    expect("insights" in card.difficulties[0]).toBe(false);
    const bare = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} locale="en" />);
    expect(bare).not.toContain("data-chart-insights");
  });

  test("detail view quotes the measured numbers the catalog now carries", () => {
    const entry = buildEntry({
      bpm: 165,
      bpm_min: 90,
      bpm_max: 240,
      duration_ms: 201_000,
      file_bytes: { maidata: 12_000, audio: 4_000_000, background: 250_000, pv: 38_000_000 },
      difficulties: [
        {
          slot: 4,
          level: "13.7",
          designer: "谱师甲",
          notes: { tap: 700, hold: 40, slide: 60, touch: 12, touch_hold: 2, break: 14, total: 828 },
          duration_ms: 198_000,
        },
      ],
    });

    const html = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale="zh" />);

    // Variable tempo reads as a span, not as a single number that looks wrong.
    expect(html).toContain("90–240（变速）");
    expect(html).toContain("3:21");
    expect(html).toContain("物量");
    expect(html).toContain(">828<");
    expect(html).toMatch(/>Break<\/span><span[^>]*>14<\/span>/);
    expect(html).not.toContain(">13+<");
    expect(html).toContain(">13.7<");
    // Size is quoted before the download, with the BGA share broken out.
    expect(html).toContain("含 BGA");
  });

  test("detail view renders nothing rather than zeroes when the numbers are absent", () => {
    const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} locale="zh" />);
    const detail = getDictionary("zh").detail;

    expect(html).not.toContain("undefined");
    expect(html).not.toContain("（变速）");
    expect(html).not.toContain(detail.durationLabel);
    expect(html).not.toContain(detail.statsTitle);
  });

  test("detail view links the artist and the charter into the catalog", () => {
    const html = renderToStaticMarkup(
      <ChartDetailPageView
        entry={buildEntry({
          artist: "歌手 1",
          difficulties: [{ slot: 4, level: "13.7", designer: "谱师甲" }],
        })}
        locale="zh"
      />
    );

    expect(html).toContain(`href="/charts?q=${encodeURIComponent("歌手 1")}"`);
    expect(html).toContain(`href="/charts?designer=${encodeURIComponent("谱师甲")}"`);
  });

  test("detail view leaves an unattributed charter unlinked", () => {
    // "-" is the source's placeholder, and the designer facet drops it — a link
    // would filter to nothing.
    const html = renderToStaticMarkup(
      <ChartDetailPageView
        entry={buildEntry({ difficulties: [{ slot: 4, level: "13", designer: "-" }] })}
        locale="zh"
      />
    );

    expect(html).not.toContain("designer=-");
  });

  test("detail source card links the host and folds the licence away", () => {
    const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} locale="zh" />);
    const detail = getDictionary("zh").detail;

    expect(html).toContain('href="https://source.example.com/song-1"');
    expect(html).toContain(">source.example.com<");
    expect(html).toContain("<details");
    expect(html).toContain(detail.licenseLabel);
  });

  test("WMAI uses the numeric chart id immediately before the local preview in every locale", () => {
    const entry = buildEntry({ id: "12065-feat", short_id: "12065", slug: "12065" });
    for (const locale of locales) {
      const html = renderToStaticMarkup(<ChartDetailPageView entry={entry} locale={locale} />);
      const actions = html.split("data-detail-secondary-actions")[1]!.split("data-chart-description")[0]!;
      const { playNow, chartPreview } = getDictionary(locale).detail;
      expect(actions.match(/https:\/\/wmai\.saop\.cc\/play\//g)).toHaveLength(1);
      expect(actions).toContain('href="https://wmai.saop.cc/play/12065"');
      expect(actions).toContain(playNow);
      expect(actions.indexOf(playNow)).toBeLessThan(actions.indexOf(chartPreview));
    }
    const noChart = { ...entry, files: { ...entry.files, maidata: "" } };
    for (const missing of [noChart, buildEntry({ short_id: "" })]) {
      const html = renderToStaticMarkup(<ChartDetailPageView entry={missing} locale="zh" />);
      expect(html).not.toContain("wmai.saop.cc/play/");
    }
  });

  test("detail view labels the preview action and explains it", () => {
    const html = renderToStaticMarkup(<ChartDetailPageView entry={buildEntry()} locale="zh" />);
    const detail = getDictionary("zh").detail;

    // The preview used to be an unlabelled 40px Maximize2 icon behind a tooltip
    // that never fires on touch.
    expect(html).toContain(detail.chartPreview);
    expect(html).toContain(detail.chartPreviewDescription);
    expect(html).toContain('href="/preview/song-1"');
    expect(html).toContain(detail.chartConfirm);
    expect(html).toContain('href="https://search.bilibili.com/video?keyword=%E6%9B%B2%E7%9B%AE%201%20maimai%20%E6%89%8B%E5%85%83"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});

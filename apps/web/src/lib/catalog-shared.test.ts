import { describe, expect, test } from "bun:test";

import {
  buildChartDescription,
  formatCategoryLabel,
  formatEntryArtist,
  formatEntryTitle,
  genreInfo,
  genreLabel,
  buildLevelGradient,
  cabinetBucket,
  chartBpmDisplay,
  clampRange,
  collectChartDesigners,
  collectDifficultyLevels,
  DIFFICULTY_TONE_COLOR,
  difficultyDisplayLevel,
  entryHasDesigner,
  entryHasLevelInRange,
  entryMatchesDifficulty,
  formatChartDuration,
  formatRangeParam,
  isFullRange,
  levelDisplayTone,
  parseBpmParam,
  parseLevelParam,
  difficultyDisplayLevels,
  formatEntrySubcategory,
  genreFilterQuery,
  chartDownloadDirName,
  genreGroupFolderName,
  getChartAssetFiles,
  getChartDownloadSpec,
  isOptionalChartAssetFile,
  isKnownVersionIndex,
  entryAddedAt,
  isRecentlyAdded,
  normalizeCabinetId,
  peakNoteDifficulty,
  resolveVersionIndex,
  sortByAddedDesc,
  sortByReleaseDesc,
  sumChartDownloadBytes,
  toCatalogCardEntry,
  UTAGE_GENRE_ID,
  versionFolderName,
  versionGroupFolderName,
  versionShortName,
  type CatalogEntry,
} from "@/lib/catalog-shared";

function buildEntry(overrides: Partial<CatalogEntry> = {}): CatalogEntry {
  return {
    id: "song-1",
    slug: "11951",
    remote_dir_name: "song-1",
    title: "曲目 1",
    title_en: "Song 1",
    artist: "歌手 1",
    artist_en: "Artist 1",
    category: "Official",
    subcategory: "BUDDiES",
    source_archive: "archive-1.adx",
    source_folder: "folder-1",
    version: "maimai DX BUDDiES",
    genre: "Anime",
    cabinet: "DX",
    short_id: "11951",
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
      entry_base_url: "/covers/song-1",
      cover_url: "/covers/song-1/bg.jpg",
      audio_url: "/covers/song-1/track.mp3",
      pv_url: "/covers/song-1/pv.mp4",
    },
    difficulties: [{ slot: 0, level: "12+", designer: "Designer 1" }],
    imported_at: "2026-06-12T12:00:00.000Z",
    ...overrides,
  };
}

describe("catalog shared helpers", () => {
  test("resolves stable version ids with a canonical-name fallback", () => {
    expect(isKnownVersionIndex(24)).toBe(true);
    expect(isKnownVersionIndex(27)).toBe(true);
    expect(isKnownVersionIndex(28)).toBe(false);
    expect(resolveVersionIndex(buildEntry({ versionid: 24, version: "stale-name" }))).toBe(24);
    expect(resolveVersionIndex(buildEntry({ versionid: 999, version: "maimai DX PRiSM" }))).toBe(23);
    expect(resolveVersionIndex(buildEntry({ versionid: undefined, version: "unmapped" }))).toBeNull();
  });

  test("localizes catalog prose and labels without changing authored metadata", () => {
    const entry = buildEntry({ genreid: 104 });
    expect(genreInfo(entry)?.id).toBe(104);
    expect(genreLabel({ genre: "ゲーム＆バラエティ" }, "id")).toBe("Gim & Ragam");
    expect(genreGroupFolderName(entry)).toBe("ゲーム＆バラエティ");
    for (const [locale, category, genre, asset] of [
      ["zht", "官方", "遊戲＆綜合", "封面圖"],
      ["id", "Resmi", "Gim & Ragam", "gambar sampul"],
      ["vi", "Chính thức", "Trò chơi & Tổng hợp", "ảnh bìa"],
      ["ko", "공식", "게임 & 버라이어티", "재킷 이미지"],
      ["ms", "Rasmi", "Permainan & Pelbagai", "imej kulit"],
      ["fil", "Opisyal", "Laro at Iba Pa", "larawan ng pabalat"],
    ] as const) {
      expect(formatCategoryLabel(entry.category, locale)).toBe(category);
      expect(formatCategoryLabel("Custom source", locale)).toBe("Custom source");
      expect(genreLabel(entry, locale)).toBe(genre);
      expect(genreLabel({ genre: "Custom genre" }, locale)).toBe("Custom genre");
      expect(formatEntryTitle(entry, locale)).toBe(entry.title);
      expect(formatEntryArtist(entry, locale)).toBe(entry.artist);
      const description = buildChartDescription(entry, locale);
      for (const fragment of [entry.title, entry.artist, entry.subcategory, "121", "12+", genre, asset]) {
        expect(description).toContain(fragment);
      }
      expect(buildChartDescription({ ...entry, assets: { ...entry.assets, has_background: false } }, locale)).not.toContain(asset);
    }
    expect(formatEntryTitle(entry, "en")).toBe(entry.title_en!);
    expect(formatEntryArtist(entry, "en")).toBe(entry.artist_en!);
    expect(genreGroupFolderName(entry)).toBe("ゲーム＆バラエティ");
  });

  test("keeps the original subcategory label for non-remote entries", () => {
    expect(formatEntrySubcategory(buildEntry())).toBe("BUDDiES");
  });

  test("getChartAssetFiles maps the AstroDX asset names and can drop the video", () => {
    const entry = buildEntry();

    expect(getChartAssetFiles(entry)).toEqual([
      // maidata stays same-origin (local mirror); bg.png/audio/pv come from R2.
      { name: "maidata.txt", url: "/adxcs/11951/maidata.txt" },
      { name: "track.mp3", url: "/covers/song-1/track.mp3" },
      { name: "bg.png", url: "/covers/song-1/bg.jpg" },
      { name: "pv.mp4", url: "/covers/song-1/pv.mp4" },
    ]);

    expect(getChartAssetFiles(entry, { includeVideo: false }).map((file) => file.name)).toEqual([
      "maidata.txt",
      "track.mp3",
      "bg.png",
    ]);

    // Missing assets (empty url) are skipped.
    const noAudio = buildEntry({
      media: { ...buildEntry().media, audio_url: "" },
    });
    expect(getChartAssetFiles(noAudio).map((file) => file.name)).toEqual([
      "maidata.txt",
      "bg.png",
      "pv.mp4",
    ]);
  });

  test("chartDownloadDirName prefixes the zero-padded shortid", () => {
    expect(chartDownloadDirName({ short_id: "70", remote_dir_name: "ジングルベル" })).toBe(
      "000070 ジングルベル"
    );
    expect(chartDownloadDirName({ short_id: "10070", remote_dir_name: "ジングルベル" })).toBe(
      "010070 ジングルベル"
    );
    expect(chartDownloadDirName({ short_id: "100070", remote_dir_name: "ジングルベル" })).toBe(
      "100070 ジングルベル"
    );
  });

  test("chartDownloadDirName falls back to the bare name without a numeric id", () => {
    expect(chartDownloadDirName({ short_id: "", remote_dir_name: "ジングルベル" })).toBe(
      "ジングルベル"
    );
    expect(chartDownloadDirName({ short_id: "n/a", remote_dir_name: "ジングルベル" })).toBe(
      "ジングルベル"
    );
  });

  test("chartDownloadDirName keeps the folder inside the USTAR path budget", () => {
    // The longest real chart name (149 bytes) — with the id prefix it would
    // blow the 155-byte tar `prefix` field once a grouping folder is added.
    const falseAmber =
      "False Amber (from the Black Bazaar, Or by A Kervan Trader from the Lands Afar, " +
      "Or Buried Beneath the Shifting Sands That Lead Everywhere but Nowhere)";
    const dir = chartDownloadDirName({ short_id: "11885", remote_dir_name: falseAmber });
    const encoder = new TextEncoder();

    expect(encoder.encode(dir).length).toBeLessThanOrEqual(125);
    expect(dir.startsWith("011885 False Amber")).toBe(true);
    // 125 + "/" + the longest grouping folder (niconico＆ボーカロイド, 29 bytes)
    // still fits tar's 155-byte prefix field.
    expect(encoder.encode(`niconico＆ボーカロイド/${dir}`).length).toBeLessThanOrEqual(155);
  });

  test("chartDownloadDirName truncates at a character boundary", () => {
    // 41 × 3-byte kana = 123 bytes; with the 7-byte prefix the 125-byte budget
    // lands mid-character and must round down, not split a code point.
    const longKana = "ア".repeat(41);
    const dir = chartDownloadDirName({ short_id: "547", remote_dir_name: longKana });

    expect(dir).toBe(`000547 ${"ア".repeat(39)}`);
    expect(new TextEncoder().encode(dir).length).toBeLessThanOrEqual(125);
  });

  test("getChartDownloadSpec carries the version and genre grouping folders", () => {
    expect(getChartDownloadSpec(buildEntry({ remote_dir_name: "11951" }))).toEqual({
      dir: "011951 11951",
      files: [
        { name: "maidata.txt", url: "/adxcs/11951/maidata.txt" },
        { name: "track.mp3", url: "/covers/song-1/track.mp3" },
        { name: "bg.png", url: "/covers/song-1/bg.jpg" },
        { name: "pv.mp4", url: "/covers/song-1/pv.mp4" },
      ],
      groupDir: "21 BUDDiES",
      genreDir: "Anime",
    });

    expect(versionGroupFolderName("maimai DX CiRCLE")).toBe("25 CiRCLE");
    expect(versionGroupFolderName("unmapped version", "未知版本")).toBe("未知版本");
  });

  test("genreGroupFolderName uses the canonical JP genre name", () => {
    // genreid wins and maps to the canonical in-game name.
    expect(genreGroupFolderName({ genreid: 103, genre: "whatever" })).toBe("東方Project");
    // The stable JP genre string resolves even without a genreid.
    expect(genreGroupFolderName({ genre: "POPS＆アニメ" })).toBe("POPS＆アニメ");
    // Unmapped genres fall back to the raw string with path separators defused.
    expect(genreGroupFolderName({ genre: "A/B\\C" })).toBe("A／B／C");
    // Nothing to go on → the unknown bucket.
    expect(genreGroupFolderName({})).toBe("Unknown");
    expect(genreGroupFolderName({ genre: "  " }, "未知曲风")).toBe("未知曲风");
  });

  test("genreFilterQuery routes 宴会場 to the cabinet filter", () => {
    // Ordinary genres filter from the genre row.
    expect(genreFilterQuery(103)).toBe("genre=103");
    expect(genreFilterQuery(101)).toBe("genre=101");
    // 宴会場 has no genre chip — the Type row's UTAGE chip is the same filter, so
    // a genre=107 link would highlight nothing in the panel.
    expect(genreFilterQuery(UTAGE_GENRE_ID)).toBe("cabinet=UTAGE");
    expect(genreFilterQuery(107)).toBe("cabinet=UTAGE");
  });

  test("level ranges match on the sort order, not the string", () => {
    const entry = buildEntry({
      difficulties: [
        { slot: 4, level: "11.2", designer: "" },
        { slot: 5, level: "12.8", designer: "" },
      ],
    });
    // 11.2 displays as "11", 12.8 as "12+".
    expect(entryHasLevelInRange(entry, "11", "12+")).toBe(true);
    expect(entryHasLevelInRange(entry, "12+", "13")).toBe(true);
    expect(entryHasLevelInRange(entry, "13", "15")).toBe(false);
    expect(entryHasLevelInRange(entry, "1", "10+")).toBe(false);
    // "12+" sits between 12 and 13 — a plain string compare would sort it after.
    expect(entryHasLevelInRange(entry, "12", "12+")).toBe(true);
    expect(entryHasLevelInRange(entry, "12", "12")).toBe(false);
  });

  test("level param reads ranges and the chip-list form it replaced", () => {
    const scale = ["1", "7", "7+", "12", "12+", "13"];
    expect(parseLevelParam("7-12+", scale)).toEqual([1, 4]);
    // A legacy list collapses to its span — a range cannot express a gap.
    expect(parseLevelParam("7,13", scale)).toEqual([1, 5]);
    expect(parseLevelParam("12+", scale)).toEqual([4, 4]);
    // Reversed ends are ordered.
    expect(parseLevelParam("13-7", scale)).toEqual([1, 5]);
    // A range with an unreadable end is discarded whole rather than half-applied
    // — "7-99" must not silently become "just level 7", a filter nobody asked for.
    expect(parseLevelParam("99", scale)).toBeNull();
    expect(parseLevelParam("7-99", scale)).toBeNull();
    expect(parseLevelParam("7-12+", [])).toBeNull();
  });

  test("bpm param reads ranges and the legacy bucket ids", () => {
    const bounds = [60, 300] as const;
    expect(parseBpmParam("120-200", bounds)).toEqual([120, 200]);
    // Detail pages linked ?bpm=<bucket id>; bucket 1 is 121–160.
    expect(parseBpmParam("1", bounds)).toEqual([121, 160]);
    expect(parseBpmParam("1,2", bounds)).toEqual([121, 200]);
    // The top bucket is open-ended and gets capped at the catalog's fastest.
    expect(parseBpmParam("3", bounds)).toEqual([201, 300]);
    // Out-of-bounds ends clamp rather than filtering to nothing.
    expect(parseBpmParam("0-9999", bounds)).toEqual([60, 300]);
    expect(parseBpmParam("nonsense", bounds)).toBeNull();
  });

  test("a full-span range counts as no filter", () => {
    expect(isFullRange([0, 5], [0, 5])).toBe(true);
    expect(isFullRange([0, 4], [0, 5])).toBe(false);
    expect(isFullRange([1, 5], [0, 5])).toBe(false);
    expect(formatRangeParam([120, 200])).toBe("120-200");
    expect(clampRange([200, 120], [0, 300])).toEqual([120, 200]);
  });

  test("the level gradient stops on each level's difficulty colour", () => {
    expect(levelDisplayTone("3")).toBe("basic");
    expect(levelDisplayTone("7+")).toBe("advanced");
    expect(levelDisplayTone("11")).toBe("expert");
    expect(levelDisplayTone("13+")).toBe("master");
    expect(levelDisplayTone("15")).toBe("remaster");

    const gradient = buildLevelGradient(["1", "8", "15"]);
    expect(gradient).toContain(`${DIFFICULTY_TONE_COLOR.basic} 0.00%`);
    expect(gradient).toContain(`${DIFFICULTY_TONE_COLOR.advanced} 50.00%`);
    expect(gradient).toContain(`${DIFFICULTY_TONE_COLOR.remaster} 100.00%`);
    // Degenerate scales still yield a usable gradient rather than NaN stops.
    expect(buildLevelGradient([])).not.toContain("NaN");
    expect(buildLevelGradient(["12"])).not.toContain("NaN");
  });

  test("cabinet buckets group the real cabinet strings, legacy ids still resolve", () => {
    // The catalog stores DX/SD or a 宴 kanji; every kanji is one UTAGE bucket.
    expect(cabinetBucket("DX")).toBe("DX");
    expect(cabinetBucket("SD")).toBe("SD");
    // Legacy spelling from pre-2026-08 catalogs and SW-cached payloads.
    expect(cabinetBucket("ST")).toBe("SD");
    expect(cabinetBucket("協")).toBe("UTAGE");
    expect(cabinetBucket("蔵")).toBe("UTAGE");
    expect(cabinetBucket("")).toBe("UTAGE");

    expect(normalizeCabinetId("UTAGE")).toBe("UTAGE");
    // The bucket was called UTG until it was renamed; shared links still say so.
    expect(normalizeCabinetId("UTG")).toBe("UTAGE");
    expect(normalizeCabinetId(" DX ")).toBe("DX");
    // ?cabinet=ST deep links from before the SD rename keep selecting standard.
    expect(normalizeCabinetId("ST")).toBe("SD");
    expect(normalizeCabinetId("nope")).toBeNull();
    expect(normalizeCabinetId("")).toBeNull();
  });

  test("prefers version and cabinet for remote entries", () => {
    expect(
      formatEntrySubcategory(
        buildEntry({
          category: "Remote",
          subcategory: "legacy-remote-subcategory",
          version: "maimai DX PRiSM",
          cabinet: "DX",
        })
      )
    ).toBe("maimai DX PRiSM / DX");
  });

  test("falls back to the source subcategory when remote version and cabinet are missing", () => {
    expect(
      formatEntrySubcategory(
        buildEntry({
          category: "Remote",
          subcategory: "maimai DX PRiSM / DX",
          version: "",
          cabinet: "",
        })
      )
    ).toBe("maimai DX PRiSM / DX");
  });

  test("versionFolderName keeps the agreed download folder names", () => {
    const expected: [string, string, string][] = [
      ["maimai", "maimai", "00 maimai"],
      ["maimai PLUS", "PLUS", "01 PLUS"],
      ["maimai GreeN", "GreeN", "02 GreeN"],
      ["maimai GreeN PLUS", "GreeN PLUS", "03 GreeN PLUS"],
      ["maimai ORANGE", "ORANGE", "04 ORANGE"],
      ["maimai ORANGE PLUS", "ORANGE PLUS", "05 ORANGE PLUS"],
      ["maimai PiNK", "PiNK", "06 PiNK"],
      ["maimai PiNK PLUS", "PiNK PLUS", "07 PiNK PLUS"],
      ["maimai MURASAKi", "MURASAKi", "08 MURASAKi"],
      ["maimai MURASAKi PLUS", "MURASAKi PLUS", "09 MURASAKi PLUS"],
      ["maimai MiLK", "MiLK", "10 MiLK"],
      ["maimai MiLK PLUS", "MiLK PLUS", "11 MiLK PLUS"],
      ["maimai FiNALE", "FiNALE", "12 FiNALE"],
      ["maimai DX", "DX", "13 DX"],
      ["maimai DX PLUS", "DX PLUS", "14 DX PLUS"],
      ["maimai DX Splash", "Splash", "15 Splash"],
      ["maimai DX Splash PLUS", "Splash PLUS", "16 Splash PLUS"],
      ["maimai DX UNiVERSE", "UNiVERSE", "17 UNiVERSE"],
      ["maimai DX UNiVERSE PLUS", "UNiVERSE PLUS", "18 UNiVERSE PLUS"],
      ["maimai DX FESTiVAL", "FESTiVAL", "19 FESTiVAL"],
      ["maimai DX FESTiVAL PLUS", "FESTiVAL PLUS", "20 FESTiVAL PLUS"],
      ["maimai DX BUDDiES", "BUDDiES", "21 BUDDiES"],
      ["maimai DX BUDDiES PLUS", "BUDDiES PLUS", "22 BUDDiES PLUS"],
      ["maimai DX PRiSM", "PRiSM", "23 PRiSM"],
      ["maimai DX PRiSM PLUS", "PRiSM PLUS", "24 PRiSM PLUS"],
      ["maimai DX CiRCLE", "CiRCLE", "25 CiRCLE"],
      ["maimai DX CiRCLE PLUS", "CiRCLE PLUS", "26 CiRCLE PLUS"],
      ["maimai DX MAGiCAL", "MAGiCAL", "27 MAGiCAL"],
    ];

    for (const [source, shortName, folder] of expected) {
      expect(versionFolderName(source)).toBe(folder);
      expect(versionShortName(source)).toBe(shortName);
    }
  });

  test("toCatalogCardEntry keeps card fields and drops the heavy download payload", () => {
    const card = toCatalogCardEntry(buildEntry({ aliases: ["曲一"], genreid: 103 }));

    expect(card.title).toBe("曲目 1");
    expect(card.aliases).toEqual(["曲一"]);
    expect(card.genreid).toBe(103);
    expect(card.difficulties).toEqual([{ slot: 0, level: "12+", designer: "Designer 1" }]);
    // Only the cover trio survives from media; file specs and URLs are gone.
    expect(card.media).toEqual({ cover_url: "/covers/song-1/bg.jpg" });
    expect("files" in card).toBe(false);
    expect("download_url" in card).toBe(false);
    expect("license_note" in card).toBe(false);
    expect("remote_dir_name" in card).toBe(false);
    // Empty optional fields are omitted entirely (payload bytes matter here).
    expect("aliases" in toCatalogCardEntry(buildEntry())).toBe(false);
    // added_at rides along so the browse page can offer a "recently added"
    // order; an older catalog without it falls back to imported_at.
    expect(card.added_at).toBe("2026-06-12T12:00:00.000Z");
    expect(
      toCatalogCardEntry(buildEntry({ added_at: "2026-05-01T00:00:00.000Z" })).added_at
    ).toBe("2026-05-01T00:00:00.000Z");
    expect("imported_at" in card).toBe(false);
    expect("added_at" in toCatalogCardEntry(buildEntry({ imported_at: undefined }))).toBe(false);
  });

  test("collectChartDesigners counts charts (not difficulty rows) per charter", () => {
    const facets = collectChartDesigners([
      // One person credited on three slots of the same chart is one chart.
      buildEntry({
        difficulties: [
          { slot: 3, level: "9", designer: "はっぴー" },
          { slot: 4, level: "12", designer: "はっぴー" },
          { slot: 5, level: "13+", designer: "Techno Kitchen" },
        ],
      }),
      buildEntry({
        difficulties: [
          { slot: 5, level: "13", designer: "はっぴー" },
          // The source writes "-" (or nothing) when the charter is unknown.
          { slot: 6, level: "14", designer: "-" },
          { slot: 7, level: "宴", designer: "" },
        ],
      }),
    ]);

    expect(facets).toEqual([
      { name: "はっぴー", count: 2 },
      { name: "Techno Kitchen", count: 1 },
    ]);
  });

  test("entryHasDesigner matches any difficulty, and an empty set filters nothing", () => {
    const entry = buildEntry({
      difficulties: [
        { slot: 4, level: "12", designer: "Techno Kitchen" },
        { slot: 5, level: "13+", designer: " はっぴー " },
      ],
    });

    expect(entryHasDesigner(entry, new Set(["はっぴー"]))).toBe(true);
    expect(entryHasDesigner(entry, new Set(["Techno Kitchen"]))).toBe(true);
    expect(entryHasDesigner(entry, new Set(["someone else"]))).toBe(false);
    expect(entryHasDesigner(entry, new Set())).toBe(true);
  });

  test("difficultyDisplayLevel groups chart constants into player-facing levels", () => {
    expect(difficultyDisplayLevel("13.4")).toBe("13");
    expect(difficultyDisplayLevel("13.6")).toBe("13+");
    expect(difficultyDisplayLevel("13.9")).toBe("13+");
    expect(difficultyDisplayLevel("13+?")).toBe("13+");
    expect(difficultyDisplayLevel("12?")).toBe("12");
    expect(difficultyDisplayLevel("15.0")).toBe("15");
    // Official "+" tiers only exist from level 7 up.
    expect(difficultyDisplayLevel("6.8")).toBe("6");
    expect(difficultyDisplayLevel("宴")).toBeNull();
    expect(difficultyDisplayLevel(" ")).toBeNull();
  });

  test("collectDifficultyLevels dedupes into display levels sorted in play order", () => {
    const entries = [
      buildEntry({
        difficulties: [
          { slot: 5, level: "13.0", designer: "" },
          { slot: 4, level: "12+", designer: "" },
        ],
      }),
      buildEntry({
        difficulties: [
          { slot: 2, level: "12.3", designer: "" },
          { slot: 3, level: "12.8", designer: "" },
          { slot: 7, level: " ", designer: "" },
        ],
      }),
    ];

    expect(collectDifficultyLevels(entries)).toEqual(["12", "12+", "13"]);
  });

  test("an unverified UTAGE level covers its whole level, both tiers", () => {
    // A constant maps to exactly one display level.
    expect(difficultyDisplayLevels("13.4")).toEqual(["13"]);
    expect(difficultyDisplayLevels("13.7")).toEqual(["13+"]);
    // "13?" has no constant behind it — it is somewhere in level 13, so it
    // occupies the level whole and answers a filter for either tier.
    expect(difficultyDisplayLevels("13?")).toEqual(["13", "13+"]);
    // Already committed to the upper tier — stays single.
    expect(difficultyDisplayLevels("13+?")).toEqual(["13+"]);
    // No official 15+ / 6+ tier exists, so those span nothing extra.
    expect(difficultyDisplayLevels("15?")).toEqual(["15"]);
    expect(difficultyDisplayLevels("6?")).toEqual(["6"]);
    expect(difficultyDisplayLevels("")).toEqual([]);
  });

  test("a 13? UTAGE chart is found by both the 13 and the 13+ range", () => {
    const utage = buildEntry({
      cabinet: "協",
      difficulties: [{ slot: 7, level: "13?", designer: "" }],
    });

    expect(entryHasLevelInRange(utage, "13", "13")).toBe(true);
    expect(entryHasLevelInRange(utage, "13+", "13+")).toBe(true);
    expect(entryHasLevelInRange(utage, "12+", "13")).toBe(true);
    expect(entryHasLevelInRange(utage, "13+", "14")).toBe(true);
    // But not levels it cannot be: 12 and below, 14 and above.
    expect(entryHasLevelInRange(utage, "1", "12+")).toBe(false);
    expect(entryHasLevelInRange(utage, "14", "15")).toBe(false);

    // An exact constant still matches only its own tier.
    const normal = buildEntry({
      difficulties: [{ slot: 5, level: "13.4", designer: "" }],
    });
    expect(entryHasLevelInRange(normal, "13", "13")).toBe(true);
    expect(entryHasLevelInRange(normal, "13+", "13+")).toBe(false);
  });

  test("the level scale includes both tiers an unverified level spans", () => {
    expect(
      collectDifficultyLevels([
        { difficulties: [{ slot: 7, level: "13?", designer: "" }] },
        { difficulties: [{ slot: 7, level: "15?", designer: "" }] },
      ])
    ).toEqual(["13", "13+", "15"]);
  });

  test("import order puts the newest arrival first regardless of version era", () => {
    const oldSongJustImported = buildEntry({
      id: "old",
      versionid: 2,
      imported_at: "2026-08-02T00:00:00.000Z",
    });
    const newSongImportedEarlier = buildEntry({
      id: "new",
      versionid: 26,
      imported_at: "2026-07-13T00:00:00.000Z",
    });

    expect(
      sortByAddedDesc([newSongImportedEarlier, oldSongJustImported]).map((e) => e.id)
    ).toEqual(["old", "new"]);
    // The version-era comparator disagrees — that is exactly the difference.
    expect(
      sortByReleaseDesc([oldSongJustImported, newSongImportedEarlier]).map((e) => e.id)
    ).toEqual(["new", "old"]);
  });

  test("import order falls back to release order and sinks undated entries", () => {
    const sameDayLow = buildEntry({ id: "low", versionid: 21, short_id: "100" });
    const sameDayHigh = buildEntry({ id: "high", versionid: 21, short_id: "200" });
    const undated = buildEntry({ id: "undated", versionid: 26, imported_at: undefined });

    expect(
      sortByAddedDesc([undated, sameDayLow, sameDayHigh]).map((e) => e.id)
    ).toEqual(["high", "low", "undated"]);
  });

  test("a content update does not make an old chart look newly added", () => {
    // 2026-09-27: filling in missing difficulties restamped imported_at on old
    // CiRCLE PLUS charts and pushed that day's new MAGiCAL charts off the rail.
    const updatedOldChart = buildEntry({
      id: "updated",
      added_at: "2026-09-07T03:46:00.000Z",
      imported_at: "2026-09-27T01:34:39.000Z",
    });
    const newChart = buildEntry({
      id: "new",
      added_at: "2026-09-27T00:40:26.000Z",
      imported_at: "2026-09-27T00:40:26.000Z",
    });

    expect(sortByAddedDesc([updatedOldChart, newChart]).map((e) => e.id)).toEqual([
      "new",
      "updated",
    ]);
  });

  test("entryAddedAt prefers added_at and falls back to imported_at", () => {
    expect(
      entryAddedAt({ added_at: "2026-09-07T00:00:00Z", imported_at: "2026-09-27T00:00:00Z" })
    ).toBe("2026-09-07T00:00:00Z");
    expect(entryAddedAt({ imported_at: "2026-09-27T00:00:00Z" })).toBe("2026-09-27T00:00:00Z");
    expect(entryAddedAt({})).toBeUndefined();
  });

  test("sortByAddedDesc leaves the input array untouched", () => {
    const entries = [
      buildEntry({ id: "a", imported_at: "2026-07-13T00:00:00.000Z" }),
      buildEntry({ id: "b", imported_at: "2026-08-02T00:00:00.000Z" }),
    ];

    sortByAddedDesc(entries);
    expect(entries.map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  test("recency is measured against the build's catalog, not a wall clock", () => {
    const generatedAt = "2026-08-08T14:30:00.000Z";

    expect(isRecentlyAdded("2026-08-02T00:00:00.000Z", generatedAt)).toBe(true);
    expect(isRecentlyAdded("2026-07-13T00:00:00.000Z", generatedAt)).toBe(false);
    // Exactly on the boundary still counts; a day past it does not.
    expect(isRecentlyAdded("2026-07-25T14:30:00.000Z", generatedAt)).toBe(true);
    expect(isRecentlyAdded("2026-07-24T14:29:00.000Z", generatedAt)).toBe(false);
  });

  test("recency tolerates skew ahead of the build and rejects unusable input", () => {
    const generatedAt = "2026-08-08T14:30:00.000Z";

    expect(isRecentlyAdded("2026-08-09T00:00:00.000Z", generatedAt)).toBe(true);
    expect(isRecentlyAdded(undefined, generatedAt)).toBe(false);
    expect(isRecentlyAdded("not a date", generatedAt)).toBe(false);
    expect(isRecentlyAdded("2026-08-08T00:00:00.000Z", "not a date")).toBe(false);
  });
});

describe("measured chart numbers", () => {
  test("asset files carry the measured size of the file they map to", () => {
    const entry = buildEntry({
      file_bytes: { maidata: 12_000, audio: 4_000_000, background: 250_000, pv: 38_000_000 },
    });

    // file_bytes is keyed by source role, the files by in-archive name — the
    // pairing is what this asserts.
    expect(getChartAssetFiles(entry)).toEqual([
      { name: "maidata.txt", url: "/adxcs/11951/maidata.txt", bytes: 12_000 },
      { name: "track.mp3", url: "/covers/song-1/track.mp3", bytes: 4_000_000 },
      { name: "bg.png", url: "/covers/song-1/bg.jpg", bytes: 250_000 },
      { name: "pv.mp4", url: "/covers/song-1/pv.mp4", bytes: 38_000_000 },
    ]);
  });

  test("an unmeasured file simply carries no size", () => {
    const files = getChartAssetFiles(buildEntry({ file_bytes: { audio: 4_000_000 } }));

    expect(files.find((file) => file.name === "track.mp3")?.bytes).toBe(4_000_000);
    expect(files.find((file) => file.name === "bg.png")).not.toHaveProperty("bytes");
  });

  test("download sizes split the video out so a BGA toggle only re-adds a term", () => {
    const charts = [
      getChartDownloadSpec(
        buildEntry({ file_bytes: { maidata: 10_000, audio: 4_000_000, pv: 38_000_000 } })
      ),
      getChartDownloadSpec(
        buildEntry({ id: "song-2", file_bytes: { maidata: 20_000, audio: 6_000_000 } })
      ),
    ];

    expect(sumChartDownloadBytes(charts)).toEqual({
      baseBytes: 10_030_000,
      videoBytes: 38_000_000,
      // bg.png on both entries plus the second entry's pv.mp4.
      unknownFiles: 3,
      unknownVideoFiles: 1,
    });
  });

  test("summing charts with nothing measured yields zeroes, never NaN", () => {
    expect(sumChartDownloadBytes([getChartDownloadSpec(buildEntry())])).toEqual({
      baseBytes: 0,
      videoBytes: 0,
      unknownFiles: 4,
      unknownVideoFiles: 1,
    });
    expect(sumChartDownloadBytes([])).toEqual({
      baseBytes: 0,
      videoBytes: 0,
      unknownFiles: 0,
      unknownVideoFiles: 0,
    });
  });

  test("duration formats as m:ss and refuses to invent one", () => {
    expect(formatChartDuration(201_000)).toBe("3:21");
    expect(formatChartDuration(59_400)).toBe("0:59");
    expect(formatChartDuration(59_600)).toBe("1:00");
    expect(formatChartDuration(0)).toBeNull();
    expect(formatChartDuration(null)).toBeNull();
    expect(formatChartDuration(undefined)).toBeNull();
    expect(formatChartDuration(Number.NaN)).toBeNull();
  });

  test("BPM widens to a range only when the chart really changes tempo", () => {
    expect(chartBpmDisplay(buildEntry({ bpm: 165, bpm_min: 90, bpm_max: 240 }))).toEqual({
      text: "90–240",
      variable: true,
    });
    // Equal extremes are a constant-tempo chart, not a range.
    expect(chartBpmDisplay(buildEntry({ bpm: 165, bpm_min: 165, bpm_max: 165 }))).toEqual({
      text: "165",
      variable: false,
    });
    expect(chartBpmDisplay(buildEntry({ bpm: 165 }))).toEqual({ text: "165", variable: false });
    expect(chartBpmDisplay(buildEntry({ bpm: null }))).toBeNull();
  });

  test("the headline note count is the busiest difficulty, ties going to the higher slot", () => {
    const counts = (total: number) => ({
      tap: total,
      hold: 0,
      slide: 0,
      touch: 0,
      touch_hold: 0,
      break: 0,
      total,
    });

    expect(
      peakNoteDifficulty({
        difficulties: [
          { slot: 3, level: "12", designer: "", notes: counts(700) },
          { slot: 4, level: "13", designer: "", notes: counts(1200) },
          { slot: 5, level: "14", designer: "", notes: counts(900) },
        ],
      })?.slot
    ).toBe(4);

    expect(
      peakNoteDifficulty({
        difficulties: [
          { slot: 3, level: "12", designer: "", notes: counts(900) },
          { slot: 5, level: "14", designer: "", notes: counts(900) },
        ],
      })?.slot
    ).toBe(5);

    expect(peakNoteDifficulty({ difficulties: [{ slot: 3, level: "12", designer: "" }] })).toBeNull();
  });
});

describe("isOptionalChartAssetFile", () => {
  test("treats only maidata and the audio track as required", () => {
    expect(isOptionalChartAssetFile("maidata.txt")).toBe(false);
    expect(isOptionalChartAssetFile("track.mp3")).toBe(false);
    // Cover art and the BGA movie are decoration AstroDX runs without.
    expect(isOptionalChartAssetFile("bg.png")).toBe(true);
    expect(isOptionalChartAssetFile("pv.mp4")).toBe(true);
  });

  test("matches on the basename so batch index prefixes do not fool it", () => {
    // Batch jobs name every file `${chartIndex}/${name}`.
    expect(isOptionalChartAssetFile("12/maidata.txt")).toBe(false);
    expect(isOptionalChartAssetFile("12/pv.mp4")).toBe(true);
    expect(isOptionalChartAssetFile("12/MAIDATA.TXT")).toBe(false);
  });
});


test("difficulty filters match any selected tier and apply level to the same chart", () => {
  const entry = {
    difficulties: [
      { slot: 2, level: "5", designer: "" },
      { slot: 5, level: "13.8", designer: "" },
      { slot: 6, level: "14", designer: "" },
    ],
  };
  expect(entryMatchesDifficulty(entry, new Set(["basic", "expert"]))).toBe(true);
  expect(entryMatchesDifficulty(entry, new Set(["expert"]))).toBe(false);
  expect(entryMatchesDifficulty(entry, new Set(["master"]), ["13+", "13+"])).toBe(true);
  expect(entryMatchesDifficulty(entry, new Set(["master"]), ["14", "14"])).toBe(false);
  expect(entryMatchesDifficulty(entry, new Set(), ["14", "14"])).toBe(true);
  expect(entryMatchesDifficulty({ difficulties: [{ slot: 7, level: "13?", designer: "" }] }, new Set(["remaster"]))).toBe(false);
});

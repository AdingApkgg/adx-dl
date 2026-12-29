import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { refreshSaltMeta } from "../../scripts/refresh-saltmeta";
import { entryMatchesDifficulty, type CatalogDifficulty } from "./catalog-shared";
import { attachCatalogMetadata, attachSaltMeta, mergeAliases, normalizeSaltMeta } from "./saltmeta";

const tags = [{ id: 1, name: { "zh-Hans": "错位", en: "Umiyuri", ja: "ウミユリ配置" } }];
const stats = {
  cnt: 12, fitDiff: 13.3456, avg: 98.3456, avgDx: 23777,
  dist: [...Array(12).fill(0), 7, 5], fcDist: [5, 3, 2, 1, 1],
};
const master = {
  type: "dx", difficulty: 3, tags: [1, 1, 777],
  regions: { cn: { internalLevel: 13.2 }, jp: { internalLevel: 13.4 }, us: null },
  fitDiffDF: stats,
};
const raw = {
  tags,
  musics: [{
    id: 417, aliases: { cn: ["海百合", "ＵＭＩ", " umi ", null, "海底譚"] },
    charts: [master, { type: "sd", difficulty: 3, regions: { cn: { internalLevel: 12.9 } } }],
  }],
};

test("SD and DX use distinct charts but share aliases, preserving the local level and source order", () => {
  const data = normalizeSaltMeta(raw);
  expect(data.songs["417"].charts["5"]).toEqual({ constants: { cn: 12.9 } });
  const difficulties: CatalogDifficulty[] = [
    { slot: 4, name: "Expert", level: "10", designer: "-" },
    { slot: 5, name: "Master", level: "13.1", designer: "A" },
  ];
  const entry = { title: "海底譚", short_id: "10417", aliases: ["U mi", "小花", "海百合"], difficulties };
  attachSaltMeta(entry, data);
  attachSaltMeta(entry, data);
  expect(entry.aliases).toEqual(["U mi", "小花", "海百合"]);
  expect(difficulties[0].insights).toBeUndefined();
  expect(difficulties[1].level).toBe("13.1");
  expect(difficulties[1].tags?.map((tag) => tag.id)).toEqual([1]);
  expect(difficulties[1].insights).toEqual({
    constants: { cn: 13.2, jp: 13.4 },
    stats: { count: 12, fit: stats.fitDiff, average: stats.avg, grades: stats.dist, combos: stats.fcDist },
  });
  expect(entryMatchesDifficulty(entry, new Set(["master"]), ["13", "13"], new Set(["1"]))).toBe(true);
  expect(entryMatchesDifficulty(entry, new Set(["expert"]), null, new Set(["1"]))).toBe(false);
  expect(entryMatchesDifficulty(entry, undefined, ["10", "10"], new Set(["1"]))).toBe(false);
  expect(entryMatchesDifficulty(entry, undefined, null, new Set(["2", "1"]))).toBe(true);
});

test("aliases compare titles, full width, case, whitespace and zero-width spaces", () => {
  expect(mergeAliases(["Song A"], [" ＳＯＮＧ a ", "Re: X", " B  B "], ["bb", "Re:\u200bX", "ReX", "a\nb", "　"]))
    .toEqual(["Re: X", "B  B", "ReX", "a b"]);
});

test("Utage inherits all three sources by song ID and title, without copying chart data", () => {
  const snapshot = normalizeSaltMeta({ tags, musics: [
    { id: 1667, aliases: { cn: ["ｌｘ", "盐", "同曲"] }, charts: [master] },
    { id: 111667, aliases: { cn: ["单独宴名"] }, charts: [
      { type: "utage", difficulty: 10, regions: { jp: { internalLevel: 14.1 } } },
    ] },
  ] });
  const song = (short_id: string, title: string, aliases: string[]) => ({
    short_id, title, aliases,
    difficulties: [{ slot: 5, name: "Master", level: "13", designer: "-" }] as CatalogDifficulty[],
  });
  const dx = song("11667", "同曲", ["LX", "柚子"]);
  const utage = song("111667", "[音]同曲", ["宴专用", "柚子"]);
  const variant = song("121667", "[協] 同曲", []);
  const remix = song("131667", "[宴]同曲 (Remix)", ["混音版"]);
  const other = song("111668", "[音]同曲", []);
  const entries = [utage, variant, remix, other, dx];
  attachCatalogMetadata(entries, snapshot);
  attachCatalogMetadata(entries, snapshot);
  expect(dx.aliases).toEqual(["LX", "柚子", "盐"]);
  expect(utage.aliases).toEqual(["宴专用", "柚子", "单独宴名", "LX", "盐"]);
  expect(utage.difficulties[0].insights).toEqual({ constants: { jp: 14.1 } });
  expect(variant.aliases).toEqual(["LX", "柚子", "盐"]);
  expect(variant.difficulties[0].insights).toBeUndefined();
  expect(variant.difficulties[0].tags).toBeUndefined();
  expect(remix.aliases).toEqual(["混音版"]);
  expect(other.aliases).toEqual([]);
});

test("duplicate Utage records merge without summing stats or assigning them to a regular song", () => {
  const chart = { type: "utage", difficulty: 10, regions: { cn: { internalLevel: 0 } }, fitDiffDF: stats };
  const data = normalizeSaltMeta({ tags, musics: [
    { id: 100851, charts: [chart], aliases: { cn: ["A"] } },
    { id: 100851, charts: [{ ...chart, regions: { jp: { internalLevel: 13 } }, tags: [1] }], aliases: { cn: ["B"] } },
    { id: 851, charts: [chart, { ...master, difficulty: 10 }] },
  ] });
  expect(Object.keys(data.songs)).toEqual(["100851"]);
  const difficulties: CatalogDifficulty[] = [2, 3].map((slot) => ({ slot, name: "Utage", level: "13?", designer: "" }));
  const entry = { title: "Utage", short_id: "100851", aliases: [], difficulties };
  attachSaltMeta(entry, data);
  expect(entry.aliases).toEqual(["A", "B"]);
  for (const d of difficulties) {
    expect(d.insights?.constants).toEqual({ jp: 13 });
    expect(d.insights?.stats?.count).toBe(12);
    expect(d.tags?.[0].zh).toBe("错位");
  }
});

test("malformed counters, placeholder constants and impossible averages do not reach the page", () => {
  const data = normalizeSaltMeta({ tags, musics: [{
    id: 120,
    charts: [{
      ...master, regions: { jp: { internalLevel: -1 }, cn: {}, us: { internalLevel: "14" } },
      fitDiffDF: { ...stats, avg: 193, fitDiff: 0, dist: [...Array(13).fill(0), 4], fcDist: [3, 8, 1, -1, 1] },
    }, {
      ...master, difficulty: 2, fitDiffDF: { ...stats, dist: [2], fcDist: [13, 0, 0, 0, 0] },
    }],
  }] });
  const charts = data.songs["10120"].charts;
  expect(charts[5].constants).toEqual({});
  expect(charts[5].stats?.fit).toBeUndefined();
  expect(charts[5].stats?.average).toBeUndefined();
  expect(charts[5].stats?.grades?.[13]).toBe(4);
  expect(charts[5].stats?.combos).toBeUndefined();
  expect(charts[4].stats?.grades).toBeUndefined();
  expect(charts[4].stats?.combos).toBeUndefined();
});

test("repeated regional releases contribute aliases, but titles and their romanization stay out", () => {
  const data = normalizeSaltMeta({ tags, musics: [
    { id: 417, aliases: { cn: ["ウミユリ", "ＵＭＩＹＵＲＩ", "海百合"] }, charts: [master] },
    { id: 417, aliases: { cn: ["海百合", "海底谭"] }, charts: [master] },
  ] });
  const entry = { title: "ウミユリ", title_romaji: "Umiyuri", short_id: "10417", aliases: [], difficulties: [] };
  attachSaltMeta(entry, data);
  expect(entry.aliases).toEqual(["海百合", "海底谭"]);
});

test("network errors, legacy responses and truncated refreshes keep the snapshot intact", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "adx-salt-"));
  const file = path.join(dir, "saltmeta.json");
  const saved = JSON.stringify(normalizeSaltMeta(raw));
  try {
    await writeFile(file, saved);
    expect(await refreshSaltMeta(file, async () => { throw new Error("offline"); })).toBe(false);
    expect(await refreshSaltMeta(file, async () => ({ musics: [] }))).toBe(false);
    expect(await refreshSaltMeta(file, async () => ({ ...raw, tags: [] }))).toBe(false);
    const missingRegion = { ...master, regions: { cn: master.regions.cn } };
    expect(await refreshSaltMeta(file, async () => ({
      ...raw, musics: [{ ...raw.musics[0], charts: [missingRegion, raw.musics[0].charts[1]] }],
    }))).toBe(false);
    expect(await readFile(file, "utf8")).toBe(saved);
    expect(await refreshSaltMeta(file, async () => raw)).toBe(true);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(JSON.parse(saved));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

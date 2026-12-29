import type { CatalogEntry } from "./catalog-shared";

export const SALTMETA_URL = "https://meta.salt.realtvop.top/meta.next.unformatted.json";
export const REGIONS = ["cn", "jp", "intl", "us"] as const;
export const GRADES = ["D", "C", "B", "BB", "BBB", "A", "AA", "AAA", "S", "S+", "SS", "SS+", "SSS", "SSS+"] as const;
export const COMBOS = ["none", "FC", "FC+", "AP", "AP+"] as const;

export type ChartTag = { id: number; zh: string; en: string; ja: string };
export type ChartInsights = {
  constants: Partial<Record<(typeof REGIONS)[number], number>>;
  stats?: {
    count: number;
    fit?: number;
    average?: number;
    grades?: number[];
    combos?: number[];
  };
};

type SnapshotChart = ChartInsights & { tags?: number[] };
type SnapshotSong = { aliases: string[]; charts: Record<string, SnapshotChart> };
export type SaltSnapshot = {
  source: string;
  tags: Record<number, ChartTag>;
  songs: Record<string, SnapshotSong>;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function distribution(values: unknown, length: number, count: number) {
  if (!Array.isArray(values) || values.length !== length ||
    !values.every((n) => Number.isSafeInteger(n) && n >= 0)) return;
  // Some co-op charts only have a grade for part of the sample.
  const total = values.reduce((sum, n) => sum + n, 0);
  return total > 0 && total <= count ? values as number[] : undefined;
}

function readStats(raw: unknown): ChartInsights["stats"] {
  if (!record(raw) || !positiveId(raw.cnt)) return;
  const { cnt, fitDiff, avg } = raw;
  return {
    count: cnt,
    fit: typeof fitDiff === "number" && fitDiff > 0 && fitDiff < 20 ? fitDiff : undefined,
    average: typeof avg === "number" && avg >= 0 && avg <= 101 ? avg : undefined,
    grades: distribution(raw.dist, GRADES.length, cnt),
    combos: distribution(raw.fcDist, COMBOS.length, cnt),
  };
}

export function aliasKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\s\u200B]+/gu, "");
}

/** Keep the first spelling, including punctuation and accents, for display. */
export function mergeAliases(titles: string[], ...sources: string[][]) {
  const seen = new Set(titles.map(aliasKey));
  const result: string[] = [];
  for (const source of sources) {
    for (const raw of source) {
      const alias = raw.trim().replace(/[\r\n\t]+/g, " ");
      const key = aliasKey(alias);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push(alias);
    }
  }
  return result;
}

/** Index only the fields we display. Never copy upstream paths, HTML or file metadata. */
export function normalizeSaltMeta(raw: unknown): SaltSnapshot {
  if (!record(raw) || !Array.isArray(raw.musics) || !Array.isArray(raw.tags)) {
    throw new Error("Expected SaltMeta next data");
  }
  const tags: SaltSnapshot["tags"] = {};
  for (const item of raw.tags) {
    if (!record(item) || !positiveId(item.id) || !record(item.name)) continue;
    const { "zh-Hans": zh, en, ja } = item.name;
    if (typeof zh !== "string" || typeof en !== "string" || typeof ja !== "string") continue;
    if (zh.trim() && en.trim() && ja.trim()) tags[item.id] = { id: item.id, zh, en, ja };
  }
  const songs: SaltSnapshot["songs"] = {};
  for (const music of raw.musics) {
    if (!record(music) || !positiveId(music.id) || !Array.isArray(music.charts)) continue;
    const aliases = record(music.aliases) && Array.isArray(music.aliases.cn)
      ? music.aliases.cn.filter((alias): alias is string => typeof alias === "string")
      : [];
    const seenIds = new Set<number>();
    for (const chart of music.charts) {
      if (!record(chart) || !record(chart.regions)) continue;
      const { type, difficulty } = chart;
      if (typeof difficulty !== "number" || !Number.isInteger(difficulty)) continue;
      const utage = type === "utage";
      if (utage ? music.id < 100000 || difficulty !== 10 :
        (type !== "sd" && type !== "dx") || music.id >= 10000 || difficulty < 0 || difficulty > 4) continue;

      const id = music.id + (type === "dx" ? 10000 : 0);
      // Utage identifies the whole chart, not a simai slot or the L/R track.
      const slot = utage ? "utage" : String(difficulty + 2);
      songs[id] ??= { aliases: [], charts: {} };
      const song = songs[id];
      if (!seenIds.has(id)) {
        song.aliases = mergeAliases([], song.aliases, aliases);
        seenIds.add(id);
      }
      // Two regional releases can have separate records with the same ID.
      song.charts[slot] ??= { constants: {} };
      const info = song.charts[slot];
      for (const region of REGIONS) {
        const data = chart.regions[region];
        const value = record(data) ? data.internalLevel : undefined;
        if (typeof value === "number" && value > 0 && value < 20) info.constants[region] = value;
      }
      const stats = readStats(chart.fitDiffDF);
      if (stats && (!info.stats || stats.count > info.stats.count)) info.stats = stats;
      if (Array.isArray(chart.tags)) {
        const ids = chart.tags.filter((id): id is number => positiveId(id) && !!tags[id]);
        if (ids.length) info.tags = [...new Set([...(info.tags ?? []), ...ids])];
      }
    }
  }
  return { source: SALTMETA_URL, tags, songs };
}

type InputEntry = Pick<CatalogEntry, "short_id" | "title" | "title_en" | "title_romaji" | "aliases" | "difficulties">;

function titlesFor(entry: InputEntry) {
  return [entry.title, entry.title_en ?? "", entry.title_romaji ?? ""];
}

/** Resolve every regular chart first, even when its Utage editions sort before it. */
export function attachCatalogMetadata(entries: InputEntry[], snapshot: SaltSnapshot) {
  const regular = new Map<number, InputEntry>();
  const utage: InputEntry[] = [];
  for (const entry of entries) {
    attachSaltMeta(entry, snapshot);
    const id = Number(entry.short_id);
    if (id >= 100000) utage.push(entry);
    else regular.set(id, entry);
  }
  for (const entry of utage) {
    // 111667 can point to DX 11667, whose LXNS nicknames live under 1667.
    // Additional editions use further offsets. A remix can share the suffix.
    const id = Number(entry.short_id);
    const base = id % 10000;
    const title = aliasKey(entry.title).replace(/^\[[^\]]+\]/u, "");
    if (!title) continue;
    for (const candidate of new Set([id - 100000, base, base + 10000])) {
      const song = regular.get(candidate);
      if (!song?.aliases?.length || aliasKey(song.title) !== title) continue;
      entry.aliases = mergeAliases(titlesFor(entry), entry.aliases ?? [], song.aliases);
      break;
    }
  }
}

/** Called on freshly parsed catalog entries, before card/search projections. */
export function attachSaltMeta(entry: InputEntry, snapshot: SaltSnapshot) {
  const song = snapshot.songs[entry.short_id];
  const aliases = mergeAliases(titlesFor(entry), entry.aliases ?? [], song?.aliases ?? []);
  if (aliases.length || entry.aliases) entry.aliases = aliases;
  if (!song) return;
  const utage = Number(entry.short_id) >= 100000;
  for (const difficulty of entry.difficulties) {
    const chart = song.charts[utage ? "utage" : difficulty.slot];
    if (!chart) continue;
    const { tags, constants, stats } = chart;
    if (tags?.length) difficulty.tags = tags.map((id) => snapshot.tags[id]);
    if (Object.keys(constants).length || stats || tags?.length) {
      difficulty.insights = { constants, stats };
    }
  }
}

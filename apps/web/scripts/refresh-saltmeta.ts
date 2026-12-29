import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeSaltMeta, REGIONS, SALTMETA_URL, type SaltSnapshot } from "../src/lib/saltmeta";

function coverage(snapshot: SaltSnapshot): Record<string, number> {
  const songs = Object.values(snapshot.songs);
  const charts = songs.flatMap((song) => Object.values(song.charts));
  return {
    songs: songs.length,
    aliases: songs.reduce((sum, song) => sum + song.aliases.length, 0),
    ...Object.fromEntries(REGIONS.map((region) => [
      region, charts.filter((chart) => chart.constants[region] != null).length,
    ])),
    tags: Object.keys(snapshot.tags).length,
    tagged: charts.filter((c) => c.tags?.length).length,
    fits: charts.filter((c) => c.stats?.fit).length,
    grades: charts.filter((c) => c.stats?.grades).length,
    combos: charts.filter((c) => c.stats?.combos).length,
  };
}

export async function refreshSaltMeta(file: string, load = download) {
  const previous = JSON.parse(await readFile(file, "utf8")) as SaltSnapshot;
  const baseline = coverage(previous);
  let next: SaltSnapshot;
  try {
    next = normalizeSaltMeta(await load());
    const counts = coverage(next);
    // A partially generated HTTP 200 must not silently erase a whole feature.
    for (const key of Object.keys(counts)) {
      if (counts[key] < baseline[key] * 0.8) {
        throw new Error(`Incomplete ${key}: ${counts[key]} (previously ${baseline[key]})`);
      }
    }
    console.log("[SaltMeta]", counts);
  } catch (error) {
    console.warn(`[SaltMeta] Keeping the saved snapshot: ${String(error)}`);
    return false;
  }
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(next)}\n`);
  await rename(temporary, file);
  return true;
}

async function download(): Promise<unknown> {
  const response = await fetch(SALTMETA_URL, { signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

if (import.meta.main) {
  await refreshSaltMeta(path.resolve("../../data/catalog/saltmeta.json"));
}

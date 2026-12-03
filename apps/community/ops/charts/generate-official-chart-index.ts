import { readFileSync, writeFileSync } from "node:fs";
import { fingerprintChartNotation } from "../../src/server/charts/official-chart-fingerprint";

type CatalogEntry = {
  slug: string;
  short_id: string;
  versionid: number;
  files: { maidata: string };
};

const root = new URL("../../../../", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL("data/catalog/index.json", root), "utf8")) as {
  entries: CatalogEntry[];
};
const digests = new Set<string>();
const chartIds = new Set<string>();
// The documented main-site copy of 1154 is based on a community recreation.
// Revisit this exclusion when its notation is verified against the arcade source.
const unverifiedRecreationIds = new Set(["1154"]);
const [option, ...extraArguments] = process.argv.slice(2);
if (extraArguments.length || (option !== undefined && option !== "--check")) {
  throw new Error("Usage: bun run apps/community/ops/charts/generate-official-chart-index.ts [--check]");
}

// The main-site catalog points each maimai chart to the numbered Alice
// notation mirror. Use the matching committed copy, excluding unlisted files.
for (const entry of catalog.entries) {
  const { slug, short_id: chartId, versionid: version } = entry;
  if (!/^\d+$/.test(chartId) || slug !== chartId || !Number.isSafeInteger(version) || version < 0) continue;
  const expectedSource = `https://astrodx-charts-alice.saop.cc/${version}/${chartId}/maidata.txt`;
  if (entry.files.maidata !== expectedSource || unverifiedRecreationIds.has(chartId)) continue;
  if (chartIds.has(chartId)) throw new Error(`Duplicate official chart ${chartId}`);

  const bytes = readFileSync(new URL(`apps/web/public/adxcs/${chartId}/maidata.txt`, root));
  const fingerprints = fingerprintChartNotation(bytes);
  if (!fingerprints.length) throw new Error(`Missing notation for official chart ${chartId}`);
  for (const digest of fingerprints) digests.add(digest);
  chartIds.add(chartId);
}

if (chartIds.size === 0) throw new Error("No official charts found in the main-site catalog");
const output = new URL("apps/community/src/server/charts/official-chart-index.json", root);
const json = `${JSON.stringify([...digests].sort(), null, 2)}\n`;
if (option === "--check") {
  if (readFileSync(output, "utf8") !== json) {
    throw new Error("Stale official chart index. Run bun run apps/community/ops/charts/generate-official-chart-index.ts");
  }
} else {
  writeFileSync(output, json);
}
console.log(`Official chart index: ${chartIds.size} charts, ${digests.size} distinct fingerprints.`);

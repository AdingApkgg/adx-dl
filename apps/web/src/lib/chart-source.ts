import { readFile } from "node:fs/promises";
import path from "node:path";
import type { SourceGroup } from "./chart-shards/source";
import imports from "@/data/chart-imports.json";

export type SourceStep = {
  role: "game" | "transcription" | "conversion" | "publisher" | "archive" | "site" | "unknown";
  name: string;
  detail?: string;
  href?: string;
  contributors?: { name: string; href?: string }[];
};

// Snapshot of TXT imports, independent of where audio, artwork and PV are hosted.
// c2b7be13: initial mirror. 6f45ecfb, d07b4f59, 7d386ca9, 6165f5da,
// 12bb5cbb, 2bb6d3d3 and 0cdcb2f5: OneCat (including full replacements).
// 4452fb39, 3ef50a5c and 22a571b1: SimaiHub. 7cd43d11: Maicharts-in-Zip and AWMC-MaiArchive.
const archives = new Map<number, string>();
for (const [ids, name] of [
  [imports.astrodxCharts, "astrodx-charts"],
  [imports.oneCat, "OneCat"],
  [imports.simaiHub, "SimaiHub"],
  [imports.maichartsInZip, "Maicharts-in-Zip"],
  [imports.awmc, "AWMC-MaiArchive"],
] as const) {
  for (const id of ids) archives.set(id, name);
}

// Only link curated destinations. Do not turn arbitrary TXT fields into URLs.
const projectLinks = new Map([
  ["maimai", "https://maimai.sega.jp/"],
  ["MaiChartManager", "https://github.com/MuNET-OSS/MaiChartManager"],
  ["MuConvert", "https://github.com/MuNET-OSS/MuConvert"],
  ["MaichartConverter", "https://github.com/Neskol/MaichartConverter"],
  ["OneCat", "https://dw.moant.cn:34225/onecat/#/official"],
  ["Maicharts-in-Zip", "https://github.com/I21b/Maicharts-in-Zip"],
  ["AWMC-MaiArchive", "https://download.awmc.cc/"],
  ["mai-chart-collection", "https://github.com/MerryMing/mai-chart-collection"],
]);

// Bilibili video BV1sBpJzBEry credits this account. Never infer profiles from search terms.
const creatorProfiles = new Map([
  ["黄金地砖", "https://space.bilibili.com/627118098"],
  ["黄金地砖-bilibili", "https://space.bilibili.com/627118098"],
]);

function destination(step: SourceStep, id: string) {
  if (step.role === "publisher") return creatorProfiles.get(step.name);
  if (step.role === "transcription" || step.role === "unknown") return;
  if (step.name === "SimaiHub" && /^\d+$/.test(id)) return `https://simaihub.dev/music/${id}`;

  const project = step.name.startsWith("MaiChartManager v") ? "MaiChartManager" : step.name;
  return projectLinks.get(project);
}

// Pair only the publisher URL with its own credit. A converter's &smsg
// link, or a URL elsewhere in the TXT, says nothing about the publisher.
function publisherHost(value: string | undefined) {
  if (!value || !/^https?:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url.hostname;
  } catch {
    return;
  }
}

export function chartSource(id: string, text: string): SourceStep[] {
  const fields = new Map<string, string>();
  for (const [, key, value] of text.matchAll(/^&([\w]+)=([^\r\n]*)/gm)) {
    fields.set(key, value.trim());
  }
  const steps: SourceStep[] = [{ role: "game", name: "maimai" }];
  const transcriber = fields.get("optimai_metadata_transcriber");
  if (transcriber) {
    const names = transcriber.split(/[,，]/).map((name) => name.trim()).filter(Boolean);
    if (names.length) steps.push({
      role: "transcription",
      name: names.join(" · "),
      contributors: names.map((name) => ({ name, href: creatorProfiles.get(name) })),
    });
  }

  // 1154 was converted locally from MA2, after the source archive was retrieved.
  if (id === "1154") steps.push({ role: "archive", name: "mai-chart-collection" });
  const converter = id === "1154" ? "MuConvert" : fields.get("ChartConvertTool") ||
    fields.get("chart_convert_tool")?.split(" by ")[0];
  // MaiChartManager embeds MuConvert. Both fields describe one conversion.
  const manager = fields.get("chartconverter");
  if (converter === "MuConvert" && manager?.startsWith("MaiChartManager v")) {
    const version = fields.get("ChartConvertToolVersion")?.split("+")[0];
    steps.push({ role: "conversion", name: manager, detail: [converter, version].filter(Boolean).join(" ") });
  } else if (converter) {
    const version = converter === "Optimai" ? fields.get("optimai_version") : fields.get("ChartConvertToolVersion");
    const detail = version?.split("+")[0];
    steps.push({ role: "conversion", name: converter, ...(detail && { detail }) });
  }

  const host = publisherHost(fields.get("chart_publisher_url") || fields.get("ChartPublisherUrl") || fields.get("ChartPublisherURL"));
  const credit = fields.get("chart_publisher") || fields.get("ChartPublisher");
  const linkedSource = host ? credit || host : undefined;
  const archive = linkedSource || archives.get(Number(id));
  // A separate legacy credit can coexist with a linked archive.
  const publisher = linkedSource ? fields.get("ChartPublisher") : credit;
  if (publisher && publisher !== archive) steps.push({ role: "publisher", name: publisher });
  if (archive) {
    steps.push(archive === "OneCat"
      ? { role: "archive", name: archive, detail: "dw.moant.cn" }
      : { role: "archive", name: archive });
  }
  if (!archive && !publisher && id !== "1154") steps.push({ role: "unknown", name: "" });
  steps.push({ role: "site", name: "iNote" });
  return steps.map((step) => {
    const href = destination(step, id);
    return href ? { ...step, href } : step;
  });
}

// Share the external P0 metadata across static detail pages in a build worker.
let metadata: Promise<Map<string, string>> | undefined;

async function loadMetadata() {
  const file = path.resolve(process.cwd(), "../../data/chart-logic/index.json");
  const groups: SourceGroup[] = JSON.parse(await readFile(file, "utf8"));
  return new Map(groups.flatMap(group => group.songs.map(song => [song.id, song.fields] as const)));
}

export async function readChartSource(id: string): Promise<SourceStep[]> {
  if (!/^\d+$/.test(id)) return chartSource("", "");
  metadata ??= loadMetadata();
  return chartSource(id, (await metadata).get(id) ?? "");
}

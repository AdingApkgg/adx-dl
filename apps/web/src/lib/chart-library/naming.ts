import type { LibraryChart } from "./model";

export const DEFAULT_NAME_TEMPLATE = "{title}";
const MAX_NAME_LENGTH = 120;
const encoder = new TextEncoder();

export function cleanLibraryName(value: string): string {
  return [...value.replaceAll(/[\r\n\t]+/g, " ").trim()].slice(0, MAX_NAME_LENGTH).join("");
}

export function renderLibraryName(
  template: string,
  chart: LibraryChart,
  index: number,
  ungrouped: string
): string {
  const tokens: Record<string, string> = {
    title: chart.title,
    name: chart.name,
    group: chart.group || ungrouped,
    index: String(index + 1).padStart(2, "0"),
  };
  return cleanLibraryName(template.replace(/\{(title|name|group|index)\}/g, (_, key: string) => tokens[key]));
}

export function archiveComponent(value: string, fallback: string, maxBytes = 94): string {
  const normalized = cleanLibraryName(value)
    .replaceAll(/[<>:"/\\|?*]/g, "_")
    .replaceAll(/\p{Cc}/gu, "")
    .replace(/^[. ]+|[. ]+$/g, "");
  let prefix = "";
  let bytes = 0;
  for (const character of normalized) {
    bytes += encoder.encode(character).length;
    if (bytes > maxBytes) break;
    prefix += character;
  }
  const result = prefix.replace(/[. ]+$/, "") || fallback;
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(result) ? `_${result}` : result;
}

/** Chart IDs remain in exported directory names so AstroDX can keep variants distinct. */
export function libraryExportCharts(charts: readonly LibraryChart[]) {
  const usedFolders = new Set<string>();
  const groups = new Map<string, string>();
  const usedGroups = new Set<string>();
  const unique = (initial: string, used: Set<string>) => {
    let name = initial;
    for (let suffix = 2; used.has(name.toLowerCase()); suffix++) name = `${initial} (${suffix})`;
    used.add(name.toLowerCase());
    return name;
  };
  return charts.map((chart) => {
    let groupDir = groups.get(chart.group);
    if (groupDir === undefined) {
      groupDir = chart.group ? unique(archiveComponent(chart.group, "Charts", 32), usedGroups) : "";
      groups.set(chart.group, groupDir);
    }
    const id = /^\d{1,6} /.exec(chart.original.dir)?.[0] ?? "";
    const dir = unique(`${id}${archiveComponent(chart.name, "Chart")}`, usedFolders);
    return { ...chart.original, dir, groupDir };
  });
}

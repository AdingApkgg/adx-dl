import type { ChartDownloadSpec } from "@/lib/catalog-shared";
import { canonicalDownloadResourceUrl } from "@/lib/download-sources";
import type { PersistedJob } from "@/components/site/downloads/persistence";

export type LibraryChart = {
  id: string;
  title: string;
  name: string;
  original: ChartDownloadSpec;
  group: string;
  downloadedAt: number;
};

export type LibraryChartPatch = Pick<LibraryChart, "id"> & Partial<Pick<LibraryChart, "name" | "group">>;

export function libraryChartsFromJob(job: PersistedJob, downloadedAt: number): LibraryChart[] {
  const buckets = new Map<number, ChartDownloadSpec>();
  for (const file of job.files) {
    if (typeof file?.name !== "string" || typeof file.url !== "string") continue;
    const match = job.kind === "batch" ? /^(\d+)\/(.+)$/.exec(file.name) : null;
    if (job.kind === "batch" && !match) continue;
    const index = match ? Number(match[1]) : 0;
    const dir = job.kind === "batch" ? job.dirByIndex?.[index] : job.title;
    if (typeof dir !== "string" || !dir) continue;
    const groupDir = job.kind === "batch" ? job.groupByIndex?.[index] : job.groupDir;
    const spec = buckets.get(index) ?? { dir, groupDir, files: [] };
    spec.files.push({
      ...file,
      name: match ? match[2] : file.name,
      url: canonicalDownloadResourceUrl(file.url, [job.sourceBaseUrl ?? ""]),
    });
    buckets.set(index, spec);
  }
  return [...buckets.values()].flatMap((original) => {
    const maidata = original.files.find((file) => file.name === "maidata.txt");
    if (!maidata) return [];
    const title = original.dir.replace(/^\d{1,6} /, "").trim() || original.dir;
    return [{
      id: maidata.url,
      title,
      name: title,
      group: original.groupDir ?? "",
      original,
      downloadedAt,
    }];
  });
}

export function mergeLibraryChart(previous: LibraryChart | undefined, incoming: LibraryChart): LibraryChart {
  if (!previous) return incoming;
  const files = new Map(previous.original.files.map((file) => [file.name, file]));
  for (const file of incoming.original.files) files.set(file.name, file);
  return {
    ...previous,
    downloadedAt: Math.max(previous.downloadedAt, incoming.downloadedAt),
    original: { ...previous.original, files: [...files.values()] },
  };
}

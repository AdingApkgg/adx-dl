import type { ChartDownloadBytes } from "@/lib/catalog-shared";
import type { getDictionary } from "@/lib/i18n";

/** Compact human-readable size for progress readouts ("45.2 MB"). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${Math.max(0, Math.round(bytes))} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(gb < 10 ? 1 : 0)} GB`;
}

export function downloadSizeLabel(
  sizes: ChartDownloadBytes,
  includeVideo: boolean,
  copy: ReturnType<typeof getDictionary>["detail"]
): string {
  const bytes = sizes.baseBytes + (includeVideo ? sizes.videoBytes : 0);
  const unknown = sizes.unknownFiles - (includeVideo ? 0 : sizes.unknownVideoFiles);
  if (bytes <= 0) return copy.sizeUnavailable;
  return unknown > 0 ? copy.sizeAtLeast(formatBytes(bytes)) : copy.sizeEstimate(formatBytes(bytes));
}

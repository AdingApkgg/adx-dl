"use client";

import Link from "next/link";
import { FolderOpenIcon, RotateCwIcon, Trash2Icon } from "lucide-react";

import { buildLocalePath, getDictionary, type Locale } from "@/lib/i18n";
import { chartLibraryCopy, CHART_LIBRARY_PATH } from "@/lib/chart-library/copy";
import { cn } from "@astrodx/ui/lib/utils";
import { directFileName, useDownloadsStore } from "./downloads-store";

/** Recent specifications can start a fresh download; file bytes are not history. */
export function DownloadHistoryList({
  locale,
  className,
}: {
  locale: Locale;
  className?: string;
}) {
  const copy = getDictionary(locale).downloads;
  const history = useDownloadsStore((state) => state.history);
  const rerunHistoryEntry = useDownloadsStore((state) => state.rerunHistoryEntry);
  const clearDownloadHistory = useDownloadsStore((state) => state.clearDownloadHistory);

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Link href={buildLocalePath(CHART_LIBRARY_PATH, locale)} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-md px-1.5 text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">
        <FolderOpenIcon aria-hidden="true" className="size-4" />
        {chartLibraryCopy(locale).title}
      </Link>
      {history.length === 0 ? (
        <p className="text-xs text-muted-foreground">{copy.historyEmpty}</p>
      ) : (
        <>
          <ul className="flex flex-col gap-1.5">
            {history.map((entry) => (
              <li
                key={entry.key}
                className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {entry.job.title}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {copy.historyEntrySummary(entry.fileCount)} · {directFileName(entry.job) ?? `.${entry.job.format}`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => rerunHistoryEntry(entry.key)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-border/70 px-2 py-1 text-xs font-medium transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <RotateCwIcon className="size-3" aria-hidden="true" />
                  {copy.historyRerun}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={clearDownloadHistory}
            className="inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Trash2Icon className="size-3" aria-hidden="true" />
            {copy.historyClear}
          </button>
        </>
      )}
    </div>
  );
}

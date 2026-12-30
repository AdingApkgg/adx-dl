"use client";

import * as React from "react";
import {
  ArrowLeftRightIcon,
  SlidersHorizontalIcon,
  DownloadIcon,
  PauseIcon,
  RotateCwIcon,
  XIcon,
} from "lucide-react";

import { AnimatePresence, EASE_OUT, motion } from "@astrodx/ui/motion";
import { Button } from "@astrodx/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@astrodx/ui/components/dropdown-menu";
import { ARCHIVE_FORMATS, type ArchiveFormat } from "@/lib/adx-archive-shared";
import { playerCopy } from "@/lib/chart-export/player-copy";
import {
  isChartVideoFile,
  sumChartDownloadBytes,
  type ChartDownloadSpec,
} from "@/lib/catalog-shared";
import { getDictionary, type Locale } from "@/lib/i18n";
import {
  DownloadSourceMenu,
  DownloadSourceSummary,
} from "./downloads/download-source-selector";
import {
  DownloadProgressBar,
} from "./downloads/download-dock";
import {
  DownloadJobNotes,
  DownloadJobStatusLine,
  DownloadStorageNotice,
} from "./downloads/download-job-notes";
import { DownloadSaveAction, getDownloadSaveAction } from "./downloads/download-save-action";
import { DownloadSupportPrompt } from "./downloads/download-support-prompt";
import { downloadSizeLabel, formatBytes } from "./downloads/format-bytes";
import { DownloadVideoOption } from "./downloads/download-video-option";
import { directFileName, jobPercent, singleJobId, useDownloadsStore } from "./downloads/downloads-store";

// framer-motion 12 removed the motion(Component) call form.
const MotionButton = motion.create(Button);

type AdxDownloadButtonProps = {
  /** Global chart download spec: chart folder, version folder and packable assets. */
  spec?: ChartDownloadSpec;
  locale: Locale;
  selection?: { slots?: number[] };
};

export function AdxDownloadButton({ spec, locale, selection }: AdxDownloadButtonProps) {
  const dictionary = getDictionary(locale);
  const detailDictionary = dictionary.detail;
  const downloadsDictionary = dictionary.downloads;
  const [legacyVideo, setIncludeVideo] = React.useState(false);
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const selectedSourceId = useDownloadsStore((state) => state.selectedSourceId);
  const setSelectedSourceId = useDownloadsStore((state) => state.setSelectedSourceId);
  const preferredFormat = useDownloadsStore((state) => state.preferredFormat);
  const setPreferredFormat = useDownloadsStore((state) => state.setPreferredFormat);
  const files = spec?.files ?? [];
  const directFile = directFileName({ kind: "single", files, selection });
  const normalizedFileName = typeof spec?.dir === "string" ? spec.dir.trim() : "";
  const canDownload = files.length > 0 && normalizedFileName.length > 0;

  // The download runs in a module-level store, so it (and this state) survives a
  // client-side navigation away from the chart page. We read the job back here to
  // keep rendering the same inline progress while the user stays on the page.
  const jobId = singleJobId(normalizedFileName);
  const job = useDownloadsStore((state) => state.jobs.find((entry) => entry.id === jobId));
  const startSingle = useDownloadsStore((state) => state.startSingle);
  const resume = useDownloadsStore((state) => state.resume);
  const restartWithSource = useDownloadsStore((state) => state.restartWithSource);
  const pause = useDownloadsStore((state) => state.pause);
  const dismiss = useDownloadsStore((state) => state.dismiss);

  const status = job?.status ?? "idle";
  const isBusy = status === "packing" || status === "archiving" || status === "queued";
  // After a full reload an interrupted job comes back as `paused`; an in-session
  // failure is `error`. Both keep completed loose files and retry unfinished ones.
  const canPause = status === "packing" || status === "queued";
  const isResumable = status === "paused" || status === "error";
  const progress = { completed: job?.completed ?? 0, total: job?.total ?? 0 };
  const fileProgress = job?.fileProgress ?? [];
  const percent = job ? jobPercent(job) : 0;

  const hasVideo = files.some((file) => isChartVideoFile(file.name));
  const includeVideo = selection ? hasVideo : legacyVideo;
  const majdataArchive = (preferredFormat === "adx" || preferredFormat === "zip")
    && files.some(file => file.name === "maidata.txt" && file.url)
    && files.some(file => file.name === "track.mp3" && file.url);

  // Quote the transfer BEFORE it starts: a chart with a BGA is routinely 40 MB
  // against 6 MB without one, and on mobile data that difference decides the
  // click. Recomputed from the (measured) per-file sizes as the BGA box flips.
  const downloadBytes = React.useMemo(
    () => sumChartDownloadBytes(spec ? [spec] : []),
    [spec]
  );
  const sizeHint = downloadSizeLabel(downloadBytes, includeVideo && hasVideo, detailDictionary);
  const presentInline = useDownloadsStore((state) => state.presentInline);
  const unpresentInline = useDownloadsStore((state) => state.unpresentInline);
  React.useEffect(() => {
    if (!canDownload) return;
    presentInline(jobId);
    return () => unpresentInline(jobId);
  }, [canDownload, jobId, presentInline, unpresentInline]);

  React.useEffect(() => {
    if (!confirmDiscard) {
      return;
    }
    const timer = window.setTimeout(() => setConfirmDiscard(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmDiscard]);

  function handleSelect(format: ArchiveFormat) {
    if (!canDownload || isBusy || status === "ready") {
      return;
    }
    startSingle({
      id: jobId,
      selection,
      title: normalizedFileName,
      files,
      groupDir: spec?.groupDir,
      includeVideo,
      format,
      sourceId: selectedSourceId,
    });
  }

  const saveAction = getDownloadSaveAction(job ? [job] : []);

  const label =
    status === "queued"
      ? downloadsDictionary.queued
      : status === "archiving"
      ? downloadsDictionary.archiving
      : status === "packing"
        ? detailDictionary.downloadPacking(progress.completed, progress.total)
        : status === "ready"
          ? downloadsDictionary.readyToSave
          : canDownload
            ? directFile ? dictionary.catalogBrowser.download
              : status === "success" ? downloadsDictionary.historyRerun : detailDictionary.onsiteDownload
            : detailDictionary.onsitePending;

  return (
    <div data-download-inline className="flex min-w-0 max-w-full flex-col gap-3">
      {saveAction ? (
        <DownloadSaveAction jobs={job ? [job] : []} locale={locale} />
      ) : isResumable ? (
        <div className="flex flex-wrap items-center gap-2">
          <MotionButton type="button" size="touch" whileTap={{ scale: 0.97 }} onClick={() => resume(jobId)}>
            <RotateCwIcon data-icon="inline-start" />
            {status === "error" ? downloadsDictionary.retry : downloadsDictionary.resume}
            {percent > 0 ? ` · ${percent}%` : null}
          </MotionButton>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="touch"
                  aria-label={downloadsDictionary.sourcePicker.switchAndRestart}
                  title={downloadsDictionary.sourcePicker.restartHint}
                />
              }
            >
              <ArrowLeftRightIcon data-icon="inline-start" />
              {downloadsDictionary.sourcePicker.switchAndRestart}
            </DropdownMenuTrigger>
            <DropdownMenuContent
              collisionPadding={8}
              className="max-h-[min(28rem,calc(100dvh-5rem))] w-[min(20rem,calc(100vw-2rem))] overscroll-contain"
            >
              <DownloadSourceMenu
                value={job?.sourceId ?? selectedSourceId}
                sourceBaseUrl={job?.sourceBaseUrl}
                onValueChange={(sourceId) => restartWithSource(jobId, sourceId)}
                copy={downloadsDictionary.sourcePicker}
                hint={downloadsDictionary.sourcePicker.restartHint}
              />
            </DropdownMenuContent>
          </DropdownMenu>
          <MotionButton
            type="button"
            whileTap={{ scale: 0.92 }}
            variant={confirmDiscard ? "destructive" : "ghost"}
            size="icon-touch"
            aria-label={
              confirmDiscard ? downloadsDictionary.confirmDiscard : downloadsDictionary.cancel
            }
            title={
              confirmDiscard ? downloadsDictionary.confirmDiscard : downloadsDictionary.cancel
            }
            onClick={() => {
              if (confirmDiscard) {
                dismiss(jobId);
              } else {
                setConfirmDiscard(true);
              }
            }}
          >
            <span className="relative flex items-center justify-center">
              {confirmDiscard ? (
                // Countdown ring mirrors the 3s auto-disarm window; the
                // setTimeout above stays the source of truth.
                <svg aria-hidden="true" viewBox="0 0 32 32" className="absolute -inset-2 size-8 -rotate-90">
                  <motion.circle
                    cx="16"
                    cy="16"
                    r="14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    initial={{ pathLength: 1 }}
                    animate={{ pathLength: 0 }}
                    transition={{ duration: 3, ease: "linear" }}
                  />
                </svg>
              ) : null}
              <motion.span
                className="flex"
                animate={confirmDiscard ? { x: [0, -2.5, 2.5, -1.5, 1.5, 0] } : { x: 0 }}
                transition={
                  confirmDiscard ? { duration: 0.35, ease: "easeInOut" } : { duration: 0.15 }
                }
              >
                <XIcon />
              </motion.span>
            </span>
          </MotionButton>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <div data-slot="button-group" className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            <Button
              type="button"
              data-download-file={!isBusy ? directFile : undefined}
              disabled={!canPause && (!canDownload || isBusy || status === "ready")}
              onClick={() => canPause ? pause(jobId) : handleSelect(preferredFormat)}
              className="h-auto min-h-12 min-w-0 flex-1 flex-wrap whitespace-normal py-2 max-[360px]:gap-1 max-[360px]:px-2 sm:flex-initial sm:px-5"
            >
              <motion.span
                className="inline-flex"
                animate={isBusy ? { y: [0, 2, 0] } : { y: 0 }}
                transition={
                  isBusy
                    ? { duration: 0.9, repeat: Infinity, ease: "easeInOut" }
                    : { duration: 0.2 }
                }
              >
                {canPause ? <PauseIcon data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}
              </motion.span>
              {canPause ? downloadsDictionary.pause : label}
              {canDownload && !isBusy ? (
                <span className="font-mono text-xs whitespace-nowrap opacity-80">
                  {directFile ?? `.${preferredFormat}`}
                </span>
              ) : null}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={!canDownload || isBusy || status === "ready"}
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-touch"
                    aria-label={downloadsDictionary.optionsLabel}
                    title={downloadsDictionary.optionsLabel}
                    className="h-auto min-h-11 self-stretch"
                  />
                }
              >
                <SlidersHorizontalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                collisionPadding={8}
                className="max-h-[min(28rem,calc(100dvh-5rem))] w-[min(20rem,calc(100vw-2rem))] overscroll-contain"
              >
                <DownloadSourceSummary sourceId={selectedSourceId} copy={downloadsDictionary.sourcePicker} className="m-2" />
                <DownloadSourceMenu
                  value={selectedSourceId}
                  onValueChange={setSelectedSourceId}
                  copy={downloadsDictionary.sourcePicker}
                />
                {!selection && (<>
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioGroup value={preferredFormat} onValueChange={(value) => setPreferredFormat(value as ArchiveFormat)}>
                    <DropdownMenuLabel>{detailDictionary.downloadFormatLabel}</DropdownMenuLabel>
                    {ARCHIVE_FORMATS.map((format) => (
                      <DropdownMenuRadioItem
                        key={format}
                        value={format}
                        closeOnClick
                        className="justify-between gap-4"
                      >
                        <span className="font-mono">.{format}</span>
                        {format === "adx" ? (
                          <span className="text-xs text-muted-foreground">
                            {detailDictionary.formatHintAdx}
                          </span>
                        ) : null}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </>)}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {canDownload && !isBusy ? (
            <span className="text-sm tabular-nums text-muted-foreground">{sizeHint}</span>
          ) : null}
          {canDownload && !isBusy && majdataArchive && (
            <p className="w-full text-sm text-muted-foreground">
              {playerCopy[locale].majdata.replace("{format}", `.${preferredFormat}`)}
            </p>
          )}
        </div>
      )}
      {!selection && hasVideo && !isBusy && !isResumable && status !== "ready" ? (
        <DownloadVideoOption
          locale={locale}
          checked={includeVideo}
          onChange={setIncludeVideo}
          videoBytes={downloadBytes.videoBytes}
          hasUnknownSize={downloadBytes.unknownVideoFiles > 0}
          disabled={isBusy}
        />
      ) : null}
      <DownloadStorageNotice locale={locale} />
      {/* One always-mounted status line for the whole job lifecycle: the
          success and error blocks below are decoration, and a conditionally
          mounted live region is exactly what screen readers do not announce. */}
      {job ? (
        <>
          <DownloadJobStatusLine job={job} locale={locale} />
          <DownloadJobNotes job={job} locale={locale} primaryArchiveIndex={saveAction?.kind === "save" ? saveAction.index : undefined} />
          <DownloadSupportPrompt locale={locale} statuses={[job.status]} />
        </>
      ) : null}
      <AnimatePresence>
        {status === "archiving" ? (
          <motion.div
            key="archive-progress"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <DownloadProgressBar percent={null} active label={downloadsDictionary.archiving} />
          </motion.div>
        ) : (status === "packing" || status === "paused") && fileProgress.length > 0 ? (
          <motion.div
            key="file-progress"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="flex min-w-0 max-w-full flex-col gap-2 overflow-hidden"
          >
            <DownloadProgressBar percent={percent} active={status === "packing" && !job?.waitingForNetwork} label={label} />
            <details className="text-xs text-muted-foreground">
              <summary className="min-h-9 cursor-pointer py-2">{dictionary.catalogBrowser.details}</summary>
              <ul className="grid gap-2">
                  {fileProgress.map((file) => {
                    const percent =
                      file.status === "done"
                        ? 100
                        : file.total
                          ? Math.min(100, Math.round((file.received / file.total) * 100))
                          : null;
                    const isIndeterminate = percent === null;
                    const skipped = file.status === "skipped";

                    return (
                      <li key={file.name} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="min-w-0 flex-1 break-all font-mono text-muted-foreground">
                            {file.name}
                          </span>
                          <span
                            aria-hidden="true"
                            className="shrink-0 tabular-nums text-muted-foreground"
                          >
                            {skipped
                              ? "—"
                              : isIndeterminate
                                ? formatBytes(file.received)
                                : `${percent}%`}
                          </span>
                        </div>
                        <DownloadProgressBar
                          percent={percent}
                          active={status === "packing" && file.status === "downloading"}
                          label={file.name}
                          fillClassName={
                            isIndeterminate
                              ? status === "paused"
                                ? "bg-primary/30"
                                : "bg-primary/40"
                              : status === "paused"
                                ? "bg-primary/40"
                                : undefined
                          }
                        />
                      </li>
                    );
                  })}
              </ul>
            </details>
          </motion.div>
        ) : null}
      </AnimatePresence>

    </div>
  );
}

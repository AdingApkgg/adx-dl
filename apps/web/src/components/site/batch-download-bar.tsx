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

import { AnimatePresence, DrawnCheck, MotionSurface, motion, useMotionProgress } from "@astrodx/ui/motion";
import { cn } from "@astrodx/ui/lib/utils";
import { Button } from "@astrodx/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@astrodx/ui/components/dropdown-menu";
import { BATCH_FORMATS, type BatchArchiveFormat } from "@/lib/adx-archive-shared";
import { MAX_BATCH_ZIP_BYTES } from "@/lib/adx-archive-layout";
import {
  isChartVideoFile,
  sumChartDownloadBytes,
  type ChartDownloadSpec,
} from "@/lib/catalog-shared";
import { downloadSizeLabel, formatBytes } from "./downloads/format-bytes";
import {
  readStorageEstimate,
  storageHeadroom,
  type StorageEstimateSnapshot,
} from "./downloads/storage-estimate";
import { getDictionary, type Locale } from "@/lib/i18n";
import {
  DownloadSourceMenu,
} from "./downloads/download-source-selector";
import {
  downloadJobMetricsText,
  downloadJobStateText,
} from "./downloads/download-status-text";
import { DownloadJobNotes, DownloadStorageNotice } from "./downloads/download-job-notes";
import { DownloadProgressBar } from "./downloads/download-dock";
import { DownloadVideoOption } from "./downloads/download-video-option";
import { DownloadSaveAction, getDownloadSaveAction } from "./downloads/download-save-action";
import { DownloadSupportPrompt } from "./downloads/download-support-prompt";
import {
  chartGroupingDir,
  newBatchJobId,
  summarizeDownloadJobs,
  useDownloadsStore,
} from "./downloads/downloads-store";

/** Above this many charts, one click could start a multi-GB transfer — confirm first. */
const CONFIRM_THRESHOLD = 50;

// Interpolate bounded visual progress without changing the store's status.
function ProgressFill({ percent, className }: { percent: number; className?: string }) {
  const scaleX = useMotionProgress(percent / 100);
  return <motion.div className={cn("h-full w-full origin-left", className)} style={{ scaleX }} />;
}

type BatchDownloadBarProps = {
  /** The selected charts to pack, one folder per chart. */
  charts: ChartDownloadSpec[];
  /** Base name for the combined archive (e.g. the version label). */
  collectionName: string;
  locale: Locale;
  onClear: () => void;
  onRemove?: (dir: string) => void;
};

export function BatchDownloadBar({
  charts,
  collectionName,
  locale,
  onClear,
  onRemove,
}: BatchDownloadBarProps) {
  const dictionary = getDictionary(locale);
  const detail = dictionary.detail;
  const browser = dictionary.catalogBrowser;
  const tray = dictionary.downloads;
  const reviewId = React.useId();
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const [individual, setIndividual] = React.useState(false);
  const [includeVideo, setIncludeVideo] = React.useState(false);
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  // Format chosen from the menu while a large selection awaits confirmation.
  const [pendingFormat, setPendingFormat] = React.useState<BatchArchiveFormat | null>(null);
  const barRef = React.useRef<HTMLDivElement | null>(null);
  const selectedSourceId = useDownloadsStore((state) => state.selectedSourceId);
  const setSelectedSourceId = useDownloadsStore((state) => state.setSelectedSourceId);
  const preferredFormat = useDownloadsStore((state) => state.preferredFormat);
  React.useEffect(() => {
    // A format change invalidates the earlier confirmation, including changes
    // coming from the global settings rather than this menu.
    setPendingFormat(null);
  }, [preferredFormat, charts, includeVideo]);
  const setPreferredFormat = useDownloadsStore((state) => state.setPreferredFormat);
  const grouping = useDownloadsStore((state) => state.preferredBatchGrouping);
  const setGrouping = useDownloadsStore((state) => state.setPreferredBatchGrouping);

  // The pack+download runs in a module-level store so it keeps going after the
  // user navigates away from this page. The bar only tracks the jobs it started
  // itself (unique ids per start) — a batch running from another page stays in
  // the floating tray instead of being adopted by (and conflicting with) this
  // bar's own selection and controls. A selection spanning several versions or
  // genres queues one job per group, so this is a set, not a single job.
  const [planning, setPlanning] = React.useState(false);
  const [jobIds, setJobIds] = React.useState<readonly string[]>([]);
  const allJobs = useDownloadsStore((state) => state.jobs);
  const jobs = React.useMemo(
    () =>
      allJobs.filter(entry => jobIds.includes(entry.id) || Boolean(entry.fallbackParentId && jobIds.includes(entry.fallbackParentId))),
    [allJobs, jobIds]
  );
  const startBatch = useDownloadsStore((state) => state.startBatch);
  const resume = useDownloadsStore((state) => state.resume);
  const restartWithSource = useDownloadsStore((state) => state.restartWithSource);
  const pause = useDownloadsStore((state) => state.pause);
  const dismiss = useDownloadsStore((state) => state.dismiss);
  const presentBottomBar = useDownloadsStore((state) => state.presentBottomBar);
  const unpresentBottomBar = useDownloadsStore((state) => state.unpresentBottomBar);
  const presentInline = useDownloadsStore((state) => state.presentInline);
  const unpresentInline = useDownloadsStore((state) => state.unpresentInline);
  const presentedIds = jobs.map((job) => job.id).join("\n");
  React.useEffect(() => {
    const ids = presentedIds ? presentedIds.split("\n") : [];
    for (const id of ids) presentInline(id);
    return () => {
      for (const id of ids) unpresentInline(id);
    };
  }, [presentedIds, presentInline, unpresentInline]);

  const count = charts.length;
  const hasVideoFiles = React.useMemo(() => charts.some((chart) => chart.files.some((file) => isChartVideoFile(file.name))), [charts]);
  const selectionBytes = React.useMemo(() => sumChartDownloadBytes(charts), [charts]);
  const quotedBytes = selectionBytes.baseBytes + (includeVideo ? selectionBytes.videoBytes : 0);
  const sizeHint = downloadSizeLabel(selectionBytes, includeVideo, detail);
  // Free space is checked at the confirmation step (see handleSelect): the
  // bytes are held twice at peak — as resumable checkpoints and again as the
  // archive Blob — and an over-quota write surfaces as a job that fails near
  // the end for no stated reason.
  const [storageEstimate, setStorageEstimate] =
    React.useState<StorageEstimateSnapshot | null>(null);
  const headroom = storageHeadroom(storageEstimate, quotedBytes);
  const storageWarning =
    headroom.availableBytes === null || headroom.level === "ok"
      ? null
      : headroom.level === "insufficient"
        ? tray.storageInsufficient(
            formatBytes(headroom.availableBytes),
            formatBytes(quotedBytes)
          )
        : tray.storageTight(formatBytes(headroom.availableBytes));

  // A selection spanning multiple grouping folders (versions or genres) saves
  // separate archives per folder; large ZIP/ADX groups split further by size.
  const groupCount = React.useMemo(
    () => new Set(charts.map((chart) => chartGroupingDir(chart, grouping))).size,
    [charts, grouping]
  );
  const summary = React.useMemo(() => summarizeDownloadJobs(jobs), [jobs]);
  const status = summary.status;
  const isBusy = planning || status === "packing" || status === "archiving" || status === "queued";
  const canPause = status === "packing" || status === "queued";
  const isResumable = status === "paused" || status === "error";
  const progress = React.useMemo(
    () =>
      jobs.reduce(
        (totals, entry) => ({
          completed: totals.completed + entry.completed,
          total: totals.total + entry.total,
        }),
        { completed: 0, total: 0 }
      ),
    [jobs]
  );
  // Split for the live region below: the coarse phase is what assistive tech
  // should hear, and the byte/rate/ETA numbers change too often to belong in a
  // region that re-reads its whole contents on every patch.
  const waiting = jobs.some((job) => job.status === "packing" && job.waitingForNetwork);
  const stateText =
    jobs.length === 0
      ? ""
      : jobs.length === 1
        ? downloadJobStateText(jobs[0], detail, tray)
        : waiting
          ? `${tray.waitingForNetwork} · ${tray.queueSummary(summary.done, summary.total)}`
          : status === "success"
          ? tray.completed
          : status === "ready"
            ? tray.readyToSave
          : status === "archiving"
            ? tray.archiving
          : tray.queueSummary(summary.done, summary.total);
  const metricsText =
    jobs.length === 1
      ? downloadJobMetricsText(jobs[0], tray)
      : jobs.length > 1 && (status === "packing" || status === "paused")
        ? `${summary.percent}%`
        : "";
  const statusText = metricsText ? `${stateText} · ${metricsText}` : stateText;
  const failedJob = jobs.find((entry) => entry.status === "error");
  const hasRetainedMobileArchives = jobs.some((job) => job.mobileBatch && job.archives?.length);
  const releasedGuideJob = jobs.findLast((entry) => entry.savedArchiveInfo);
  const hasCurrentSavedArchive = jobs.some((entry) => entry.archives?.some((archive) => archive.requested));
  const noteJobs = jobs.filter((entry) => entry.archives?.length || entry.id === failedJob?.id ||
    (entry === releasedGuideJob && !hasCurrentSavedArchive) ||
    (entry.mobileMemoryWarning && entry.status !== "queued" && !entry.savedArchiveInfo));
  const saveAction = getDownloadSaveAction(jobs);
  const canDownload = count > 0 && !isBusy && !isResumable && status !== "ready" && !hasRetainedMobileArchives;

  // Tell the floating tray a full-width bottom bar is on screen so it lifts
  // itself above instead of overlapping on phones.
  React.useEffect(() => {
    presentBottomBar();
    return () => unpresentBottomBar();
  }, [presentBottomBar, unpresentBottomBar]);

  React.useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) {
      return;
    }
    const root = document.documentElement;
    const updateHeight = () => {
      root.style.setProperty("--batch-download-bar-height", `${Math.ceil(bar.offsetHeight)}px`);
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--batch-download-bar-height");
    };
  }, []);

  React.useEffect(() => {
    if (!confirmDiscard) {
      return;
    }
    const timer = window.setTimeout(() => setConfirmDiscard(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmDiscard]);

  async function beginBatch(format: BatchArchiveFormat) {
    if (!canDownload) return;
    // Finished runs from this bar are done communicating — clear them instead
    // of letting them pop into the tray as stale success rows.
    for (const entry of jobs) {
      if (entry.status === "success" && !(entry.mobileBatch && entry.archives?.length)) {
        dismiss(entry.id);
      }
    }
    setReviewOpen(false);
    setPlanning(true);
    try {
      const ids = await startBatch({
        id: newBatchJobId(), title: collectionName, charts, includeVideo, format,
        sourceId: selectedSourceId, grouping, individual,
      });
      setJobIds(ids);
    } finally {
      setPlanning(false);
    }
  }

  function handleSelect(format: BatchArchiveFormat) {
    if (!canDownload) {
      return;
    }
    // Select-all makes a multi-gigabyte transfer one click away — above the
    // threshold, ask once before committing.
    if (count > CONFIRM_THRESHOLD || quotedBytes >= 256 * 1024 * 1024) {
      setPendingFormat(format);
      // The estimate is only read when a confirmation is actually shown:
      // navigator.storage.estimate() is not free, and quoting free space next
      // to a three-chart download would be noise.
      void readStorageEstimate().then(setStorageEstimate);
      return;
    }
    beginBatch(format);
  }

  function confirmPending() {
    if (pendingFormat === null || pendingFormat !== useDownloadsStore.getState().preferredFormat) {
      setPendingFormat(null);
      return;
    }
    beginBatch(pendingFormat);
    setPendingFormat(null);
  }

  const percent = summary.percent;
  // Every control acts on the whole set this bar started; per-job controls live
  // in the floating tray.
  const resumeAll = (): void => {
    for (const entry of jobs) {
      if (entry.status === "paused" || entry.status === "error") {
        resume(entry.id);
      }
    }
  };
  const pauseAll = (): void => {
    for (const entry of jobs) {
      pause(entry.id);
    }
  };
  const dismissAll = (): void => {
    for (const entry of jobs) {
      dismiss(entry.id);
    }
  };
  const restartAllWithSource = (sourceId: Parameters<typeof restartWithSource>[1]): void => {
    for (const entry of jobs) {
      if (entry.status === "paused" || entry.status === "error") {
        restartWithSource(entry.id, sourceId);
      }
    }
  };

  return (
    <MotionSurface as="div" pattern="sheet"

      className="pointer-events-none fixed inset-x-0 bottom-(--floating-bottom) z-40 flex justify-center px-3 sm:px-6"
    >
      <div
        ref={barRef}
        style={{ maxHeight: "min(50dvh, calc(100dvh - var(--floating-bottom) - 6rem))" }}
        data-batch-download-bar
        className="pointer-events-auto flex w-full max-w-2xl flex-col gap-2 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-popover p-3 shadow-lg ring-1 ring-foreground/5 sm:px-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold tabular-nums">{browser.selectedCount(count)}</p>
            {canDownload ? <p className="text-xs tabular-nums text-muted-foreground">{sizeHint}</p> : null}
          </div>
          {saveAction ? (
            <DownloadSaveAction jobs={jobs} locale={locale} />
          ) : isResumable ? (
            <>
              <Button type="button" size="touch" onClick={resumeAll}>
                <RotateCwIcon data-icon="inline-start" />
                {status === "error" ? tray.retry : tray.resume}
                {percent > 0 ? ` · ${percent}%` : null}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="touch"
                      aria-label={tray.sourcePicker.switchAndRestart}
                      title={tray.sourcePicker.restartHint}
                    />
                  }
                >
                  <ArrowLeftRightIcon data-icon="inline-start" />
                  {tray.sourcePicker.switchAndRestart}
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  collisionPadding={8}
                  className="max-h-[min(28rem,calc(100dvh-5rem))] w-[min(20rem,calc(100vw-2rem))] overscroll-contain"
                >
                  <DownloadSourceMenu
                    value={jobs[0]?.sourceId ?? selectedSourceId}
                    sourceBaseUrl={jobs[0]?.sourceBaseUrl}
                    onValueChange={restartAllWithSource}
                    copy={tray.sourcePicker}
                    hint={tray.sourcePicker.restartHint}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                type="button"
                variant={confirmDiscard ? "destructive" : "ghost"}
                size="icon-touch"
                aria-label={confirmDiscard ? tray.confirmDiscard : tray.cancel}
                title={confirmDiscard ? tray.confirmDiscard : tray.cancel}
                onClick={() => {
                  if (confirmDiscard) {
                    dismissAll();
                  } else {
                    setConfirmDiscard(true);
                  }
                }}
              >
                <XIcon />
              </Button>
            </>
          ) : (
            <div data-slot="button-group" className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="touch"
                disabled={!canPause && (!canDownload || isBusy)}
                onClick={() => canPause ? pauseAll() : handleSelect(preferredFormat)}
                className="h-auto min-h-11 whitespace-normal py-2"
              >
                {canPause ? <PauseIcon data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}
                {canPause ? tray.pause : status === "archiving"
                  ? tray.archiving
                  : isBusy
                    ? detail.downloadPacking(progress.completed, progress.total)
                    : status === "ready"
                      ? tray.readyToSave
                      : status === "success" ? tray.historyRerun : browser.batchDownload}
                {canDownload ? (
                  <span className="font-mono text-[11px] opacity-75">
                    .{preferredFormat}
                  </span>
                ) : null}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger
                  disabled={!canDownload || isBusy}
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-touch"
                      aria-label={tray.optionsLabel}
                      title={tray.optionsLabel}
                      className="min-h-11"
                    />
                  }
                >
                  <SlidersHorizontalIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  collisionPadding={8}
                  className="max-h-[min(28rem,calc(100dvh-5rem))] w-[min(20rem,calc(100vw-2rem))] overscroll-contain"
                >
                  <DownloadSourceMenu
                    value={selectedSourceId}
                    onValueChange={setSelectedSourceId}
                    copy={tray.sourcePicker}
                  />
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioGroup value={preferredFormat} onValueChange={(value) => { setPendingFormat(null); setPreferredFormat(value as BatchArchiveFormat); }}>
                    <DropdownMenuLabel>{detail.downloadFormatLabel}</DropdownMenuLabel>
                    {BATCH_FORMATS.map((format) => (
                      <DropdownMenuRadioItem
                        key={format}
                        value={format}
                        closeOnClick
                        className="justify-between gap-4"
                      >
                        <span className="font-mono">.{format}</span>
                        {format === "adx" ? (
                          <span className="text-xs text-muted-foreground">
                            {detail.formatHintAdx}
                          </span>
                        ) : null}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioGroup
                    value={individual ? "individual" : grouping}
                    onValueChange={(value) => {
                      setIndividual(value === "individual");
                      if (value !== "individual") setGrouping(value === "genre" ? "genre" : "version");
                    }}
                  >
                    <DropdownMenuLabel>{tray.groupingLabel}</DropdownMenuLabel>
                    <DropdownMenuRadioItem
                      value="version"
                      closeOnClick={false}
                    >
                      {tray.groupingVersion}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem
                      value="genre"
                      closeOnClick={false}
                    >
                      {tray.groupingGenre}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="individual" closeOnClick={false}>
                      {tray.downloadIndividual}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>

        {canDownload ? (
          <div className="flex flex-wrap items-center justify-between gap-x-2 border-t border-border/60 pt-1">
            <button
              type="button"
              aria-expanded={reviewOpen}
              aria-controls={reviewOpen ? reviewId : undefined}
              onClick={() => setReviewOpen((open) => !open)}
              className="min-h-11 rounded-md px-1 text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {tray.reviewSelection}
            </button>
            {hasVideoFiles ? (
              <DownloadVideoOption
                locale={locale}
                checked={includeVideo}
                onChange={setIncludeVideo}
                videoBytes={selectionBytes.videoBytes}
                hasUnknownSize={selectionBytes.unknownVideoFiles > 0}
                disabled={false}
                compact
              />
            ) : null}
          </div>
        ) : null}

        {canDownload && reviewOpen ? (
          <div id={reviewId} className="flex min-h-0 flex-col gap-2 rounded-xl border border-border/70 bg-muted/30 p-2">
            <p className="px-1 text-xs text-muted-foreground">
              {individual ? tray.downloadIndividualHint : groupCount > 1
                ? grouping === "genre" ? tray.batchSplitSummaryGenre(groupCount) : tray.batchSplitSummary(groupCount)
                : null}
            </p>
            <ul className="max-h-40 overflow-y-auto overscroll-contain">
              {charts.map((chart) => (
                <li key={chart.dir} className="flex min-w-0 items-center gap-2 border-b border-border/40 px-1 text-sm last:border-0">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{chart.dir.replace(/^\d+ /, "")}</span>
                  {onRemove ? (
                    <Button type="button" variant="ghost" size="icon-touch" aria-label={`${tray.cancel} · ${chart.dir}`} onClick={() => onRemove(chart.dir)}>
                      <XIcon />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            <Button type="button" variant="outline" size="touch" onClick={onClear} className="w-fit">
              {browser.clearSelection}
            </Button>
          </div>
        ) : null}

        <DownloadStorageNotice locale={locale} />

        {/* Invalidated confirmations leave immediately, including their focusable controls. */}
          {pendingFormat !== null && pendingFormat === preferredFormat && !isBusy ? (
            <MotionSurface as="div" pattern="popup"
              key="confirm"

              className="flex flex-wrap items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1 text-xs text-muted-foreground">
                <p>
                  {tray.batchConfirm(count, includeVideo)}
                  {sizeHint ? <span className="ml-1 tabular-nums">{sizeHint}</span> : null}
                </p>
                {includeVideo && hasVideoFiles ? (
                  <p className="mt-0.5">{tray.batchVideoLargeHint}</p>
                ) : null}
                {pendingFormat !== "tar.gz" && quotedBytes > MAX_BATCH_ZIP_BYTES ? (
                  <p className="mt-0.5">{tray.batchSizeSplitHint}</p>
                ) : null}
                {storageWarning ? (
                  <p
                    className={cn(
                      "mt-0.5",
                      headroom.level === "insufficient"
                        ? "text-destructive"
                        : "text-amber-800 dark:text-amber-300"
                    )}
                  >
                    {storageWarning}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="touch"
                  onClick={() => setPendingFormat(null)}
                >
                  {tray.cancel}
                </Button>
                <Button type="button" size="touch" onClick={confirmPending}>
                  {tray.batchConfirmStart}
                </Button>
              </div>
            </MotionSurface>
          ) : null}
        <AnimatePresence mode="wait">
          {status === "archiving" ? (
            <MotionSurface as="div" pattern="disclosure"
              key="archiving"

              className="overflow-hidden"
            >
              <DownloadProgressBar percent={null} active label={tray.archiving} />
              <p aria-hidden="true" className="mt-1.5 text-xs text-muted-foreground">
                {statusText}
              </p>
            </MotionSurface>
          ) : status === "packing" || status === "paused" || status === "queued" ? (
            <MotionSurface as="div" pattern="disclosure"
              key="progress"

              className="overflow-hidden"
            >
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label={collectionName}
                className="h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <ProgressFill
                  percent={percent}
                  className={cn(
                    "transition-colors",
                    status === "paused" ? "bg-primary/40" : "bg-primary"
                  )}
                />
              </div>
              <p aria-hidden="true" className="mt-1.5 text-xs text-muted-foreground">
                {statusText}
              </p>
            </MotionSurface>
          ) : status === "success" || status === "ready" ? (
            <MotionSurface as="div" pattern="popup"
              key="success"
              aria-hidden="true"

              className="flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              {/* Self-drawing check — the payoff moment for a finished batch. */}
              <DrawnCheck size={14} className="shrink-0 text-primary" />
              <span>{stateText}</span>
            </MotionSurface>
          ) : status === "error" ? (
            <MotionSurface as="p" pattern="popup"
              key="error"
              aria-hidden="true"

              className="text-xs text-destructive"
            >
              {statusText}
            </MotionSurface>
          ) : null}
        </AnimatePresence>
        <DownloadSupportPrompt locale={locale} statuses={status === "success" ? ["success"] : []} />
        {/* Always mounted: a live region that appears together with its text is
            what most screen readers fail to announce, which is exactly how the
            terminal states used to go unreported. */}
        <p role="status" className="sr-only">
          {stateText}
        </p>
        <div className="flex max-h-60 flex-col gap-2 overflow-y-auto overscroll-contain">
          {noteJobs.map((entry) => (
            <DownloadJobNotes
              key={entry.id}
              job={entry}
              locale={locale}
              primaryArchiveIndex={saveAction?.kind === "save" && saveAction.job.id === entry.id ? saveAction.index : undefined}
            />
          ))}
        </div>
      </div>
    </MotionSurface>
  );
}

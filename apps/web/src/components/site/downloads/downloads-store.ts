import { create } from "zustand";
import { releaseArchiveBlob, canStreamArchive, ArchiveStorageUnavailableError, throwIfArchiveAborted } from "@/lib/adx-archive-storage";
import { splitNestedZipCharts } from "@/lib/adx-archive-layout";

import {
  ARCHIVE_FORMATS,
  getArchiveDownloadFileName,
  saveBlobAsFile,
  requiresManualArchiveSave,
  type AdxArchiveInput,
  type ArchiveProgress,
  type ArchiveFormat,
  type BatchArchiveFormat,
  type NestedChart,
} from "@/lib/adx-archive-shared";
import type { AdxRemoteFile } from "@/lib/adx-directory";
import {
  isChartVideoFile,
  isOptionalChartAssetFile,
  type ChartDownloadSpec,
} from "@/lib/catalog-shared";
import {
  DOWNLOAD_SOURCE_PROBE_TTL_MS,
  probeCustomDownloadSource,
  probeDownloadSource,
  type DownloadSourceProbe,
} from "@/lib/download-source-probe";
import {
  canonicalDownloadResourceUrl,
  CUSTOM_DOWNLOAD_SOURCE_ID,
  DEFAULT_DOWNLOAD_SOURCE_ID,
  DOWNLOAD_SOURCES,
  getSelectableDownloadSource,
  inferDownloadSourceId,
  isCustomDownloadSourceId,
  normalizeCustomDownloadSourceName,
  normalizeCustomDownloadSourceUrl,
  pickFailoverDownloadSource,
  rerouteDownloadFiles,
  routeChartDownloadSpecs,
  routeDownloadFiles,
  type CustomDownloadSourceConfig,
  type CustomDownloadSourceId,
  type DownloadSourceId,
} from "@/lib/download-sources";
import { loadPackableAliasIndex, type PackableAliasIndex } from "@/lib/maidata-aliases";
import { chartDirWithMaidataId, packMaidataInputs } from "@/lib/maidata-title";
import { selectSimai } from "@/lib/chart-export/select-simai";
import {
  runMultiFileDownload,
  type AdxFileProgress,
  type DownloadFileInput,
  type SkippedDownloadFile,
} from "./download-engine";
import {
  clearHistory,
  deleteBatchSelection,
  deleteJob,
  fileKey,
  loadAllJobs,
  loadBatchSelections,
  loadFilesForJob,
  loadCheckpointFile,
  loadHistory,
  MAX_DOWNLOAD_HISTORY,
  persistFile,
  persistBatchSelection,
  persistJob,
  recordHistory,
  recordLibraryDownload,
  replaceJobKeepingCompletedFiles,
  subscribeToCheckpointFailures,
  type DownloadHistoryEntry,
  type PersistedFile,
  type PersistedJob,
  type PersistedBatchSelection,
} from "./persistence";
import { requestPersistentStorage } from "./storage-estimate";

/**
 * A download job. The store is a module-level singleton, so a job keeps running
 * (and updating) after the component that started it unmounts on a client-side
 * navigation. Whole files are checkpointed in IndexedDB, so an interrupted job
 * comes back as `paused`, skips completed files, and restarts only the unfinished
 * files from byte zero.
 */
export type DownloadJob = {
  id: string;
  /** One explicitly selected file uses the same queue and save UI, with no archive. */
  directFile?: string;
  kind: "single" | "batch";
  /** Small mobile batches retain only one pending group until explicitly released. */
  mobileBatch?: boolean;
  fallbackParentId?: string;
  /** Import instructions remain available after explicitly releasing large archive Blobs. */
  savedArchiveInfo?: { fileNames: string[]; format: ArchiveFormat; archiveCount: number };
  mobileMemoryWarning?: "unknown-size" | "oversized-chart";
  /** Resume keeps old checkpoints; only an explicit restart adopts small mobile groups. */
  mobileLegacyBatch?: boolean;
  /** Display name — the chart directory name or the batch collection name. */
  title: string;
  /** Route chosen when the job started; remains stable across pause/resume. */
  sourceId: DownloadSourceId;
  /** Exact route root, so an existing custom-source job is independent of later edits. */
  sourceBaseUrl?: string;
  /** Custom route label snapshot, retained even if that route is later deleted. */
  sourceName?: string;
  format: ArchiveFormat;
  /**
   * `queued` = accepted but waiting for a download slot; `packing` = fetching
   * files; `archiving` = all bytes on hand, building the archive blob (can take
   * a while for big batches — distinct so the UI doesn't look frozen at 100%).
   * `paused` = interrupted (reload or manual pause), awaiting manual resume.
   * `ready` = packed, awaiting a user-initiated save; `success` means save
   * requests were sent, not that the browser confirmed a file on disk.
   */
  status: "queued" | "packing" | "archiving" | "ready" | "success" | "error" | "paused";
  /** Built archives stay available for a user-initiated save or retry. */
  archives?: { fileName: string; bytes: number; requested: boolean; error: boolean }[];
  /** Files finished downloading so far / total files to fetch. */
  completed: number;
  total: number;
  /** Aggregate byte progress (0 total when no file size is known yet). */
  receivedBytes: number;
  totalBytes: number;
  /** True when `totalBytes` extrapolated files that had not declared a size. */
  totalBytesEstimated: boolean;
  /** Smoothed transfer rate in bytes/second (0 until measured). */
  speedBps: number;
  waitingForNetwork?: boolean;
  /** Milliseconds left at the current smoothed rate, or null when unknowable. */
  etaMs: number | null;
  /** Per-file byte progress; only populated for single-chart downloads. */
  fileProgress: AdxFileProgress[];
  /** Current in-archive file while locally writing the final .adx/.zip/.tar.gz. */
  archiveCurrentFile: string | null;
  error: string | null;
  /**
   * Coarse cause so the UI can show a friendly, localized message. `missing`
   * (a permanent 4xx) and `server` (5xx) used to be bucketed as `network`,
   * which told the user to "just retry" a file that will never exist.
   */
  errorKind: "offline" | "network" | "missing" | "server" | "unknown" | null;
  /** Verbatim URL + status, for the expandable detail block and its copy button. */
  errorDetail: string | null;
  /** Optional assets the mirror did not have; the archive is complete without them. */
  skippedFiles: SkippedDownloadFile[];
  /** Route this run moved to by itself after a failure, until the user acts. */
  autoSwitchedTo: DownloadSourceId | null;
  /** Disambiguates a restart from a stale auto-dismiss timer. */
  startedAt: number;
};

export function directFileName(spec: Pick<PersistedJob, "kind" | "selection" | "files">) {
  return spec.kind === "single" && spec.selection && spec.files.length === 1
    ? spec.files[0].name : undefined;
}

type StartSingleParams = {
  id: string;
  selection?: PersistedJob["selection"];
  title: string;
  files: AdxRemoteFile[];
  groupDir?: string;
  includeVideo: boolean;
  format?: ArchiveFormat;
  sourceId?: DownloadSourceId;
};

/** Folder layout inside a batch archive: one folder per version or per genre. */
export type BatchGrouping = "version" | "genre";

export const BATCH_GROUPINGS: readonly BatchGrouping[] = ["version", "genre"];

/** The grouping folder a chart lands in under the given batch layout. */
export function chartGroupingDir(
  chart: Pick<ChartDownloadSpec, "groupDir" | "genreDir">,
  grouping: BatchGrouping
): string {
  return (grouping === "genre" ? chart.genreDir : chart.groupDir) ?? "";
}

type StartBatchParams = {
  id: string;
  title: string;
  charts: ChartDownloadSpec[];
  includeVideo: boolean;
  format?: BatchArchiveFormat;
  sourceId?: DownloadSourceId;
  /** Internal restart snapshot: an older custom route may no longer be configured. */
  sourceBaseUrl?: string;
  sourceName?: string;
  /** Folder grouping inside the archive; defaults to the stored preference. */
  grouping?: BatchGrouping;
  /** Save each chart separately instead of merging charts. */
  individual?: boolean;
};

type DownloadsState = {
  jobs: DownloadJob[];
  /** Shared choice so every single and batch download entry stays consistent. */
  selectedSourceId: DownloadSourceId;
  /** Device-local user routes. Built-in routes live in DOWNLOAD_SOURCES instead. */
  customSources: CustomDownloadSourceConfig[];
  /** Global one-click archive format; each running job keeps its own snapshot. */
  preferredFormat: ArchiveFormat;
  /** Batch archive folder layout (per version / per genre); device-local. */
  preferredBatchGrouping: BatchGrouping;
  /** Append community aliases to `&title` when packing a maidata; device-local. */
  maidataAliases: boolean;
  /** Keep decimal chart constants in `&lv_N=` when packing a maidata; device-local. */
  maidataPreciseLevels: boolean;
  /** One shared latency snapshot prevents every picker from probing independently. */
  sourceProbes: DownloadSourceProbeMap;
  /**
   * Ref-count of job ids currently rendered inline by an on-page component, so
   * the floating tray can avoid showing the same progress twice.
   */
  presented: Record<string, number>;
  /**
   * Ref-count of full-width bottom bars on screen (the batch download bar), so
   * the floating tray can lift itself above them instead of overlapping.
   */
  bottomBars: number;
  /** Newest-first completed downloads that can be started again as-is. */
  history: DownloadHistoryEntry[];
  /**
   * Set once a checkpoint write has failed. Everything still downloads, but the
   * "已完成文件会保留" promise no longer holds across a reload, and the UI has
   * to stop making it.
   */
  checkpointsUnavailable: boolean;
  /** An older tab prevents opening the current download cache schema. */
  checkpointsBlocked: boolean;
  startSingle: (params: StartSingleParams) => void;
  /** Returns the queued job ids — one per version/genre group in the selection. */
  startBatch: (params: StartBatchParams) => Promise<string[]>;
  setSelectedSourceId: (sourceId: DownloadSourceId) => void;
  setPreferredFormat: (format: ArchiveFormat) => void;
  setPreferredBatchGrouping: (grouping: BatchGrouping) => void;
  setMaidataAliases: (enabled: boolean) => void;
  setMaidataPreciseLevels: (enabled: boolean) => void;
  /** Adds a device-local route and returns its stable id when valid. */
  addCustomSource: (name: string, url: string) => CustomDownloadSourceId | null;
  /** Updates a custom route without changing running-job snapshots. */
  updateCustomSource: (
    id: CustomDownloadSourceId,
    name: string,
    url: string
  ) => boolean;
  /** Built-ins are rejected; deleting the selected custom route restores R2. */
  removeCustomSource: (id: DownloadSourceId) => boolean;
  refreshSourceProbes: (force?: boolean) => Promise<void>;
  /** Keeps completed files and restarts unfinished files on another route. */
  restartWithSource: (id: string, sourceId: DownloadSourceId) => void;
  resume: (id: string) => void;
  restartLegacyBatch: (id: string) => Promise<string[]>;
  /**
   * Restarts every job a lost connection left stranded. Called when the tab
   * comes back to the foreground online — a phone that backgrounded mid-batch
   * otherwise showed a wall of failures nobody had asked for.
   */
  resumeInterrupted: () => number;
  /** Aborts in-flight files but keeps its spec and whole-file checkpoints. */
  pause: (id: string) => void;
  /** Synchronous so the download starts within the button's user gesture. */
  saveArchive: (id: string, index: number) => boolean;
  /** User has verified every file is saved; releases this mobile batch and its URLs. */
  confirmSavedBatch: (id: string) => boolean;
  dismiss: (id: string) => void;
  /** Queues a finished download again under a fresh job id. */
  rerunHistoryEntry: (key: string) => Promise<void>;
  clearDownloadHistory: () => void;
  hydrateFromStorage: () => void;
  presentInline: (id: string) => void;
  unpresentInline: (id: string) => void;
  presentBottomBar: () => void;
  unpresentBottomBar: () => void;
};

/**
 * Cap on automatic route switches per job. Two is enough to escape one bad
 * mirror plus one unlucky second pick; beyond that the failure is almost
 * certainly the user's own connection, and silently churning through all six
 * routes only delays telling them so.
 */
const MAX_AUTO_SOURCE_SWITCHES = 2;

/**
 * Ignore the first moments of a transfer when quoting a finish time: the EMA
 * has not converged yet, and a wildly wrong "剩余 47 分钟" is worse than none.
 */
const MIN_ETA_SPEED_BPS = 16 * 1024;

/**
 * Download slots. A grouped batch enqueues one job per version/genre, so
 * without a cap "select all" would open dozens of jobs × their own per-file
 * concurrency at once. Two slots rather than one: a job parked in a retry
 * backoff or waiting for connectivity would otherwise stall the whole queue.
 */
const MAX_ACTIVE_JOBS = 2;
const MOBILE_BATCH_CHARTS = 8;
const MOBILE_BATCH_BYTES = 128 * 1024 * 1024;

function isKnownDownloadSize(bytes: number | undefined): bytes is number {
  return typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0;
}

/** Keep whole charts; unknown sizes get their own conservative part. */
function splitSmallChartSpecs(charts: ChartDownloadSpec[]): ChartDownloadSpec[][] {
  const parts: ChartDownloadSpec[][] = [];
  let current: ChartDownloadSpec[] = [];
  let bytes = 0;
  const flush = () => { if (current.length) parts.push(current); current = []; bytes = 0; };
  for (const chart of charts) {
    if (chart.files.some(file => !isKnownDownloadSize(file.bytes))) { flush(); parts.push([chart]); continue; }
    const size = chart.files.reduce((sum, file) => sum + file.bytes!, 0);
    if (current.length && (current.length >= MOBILE_BATCH_CHARTS || bytes + size > MOBILE_BATCH_BYTES)) flush();
    current.push(chart); bytes += size;
  }
  flush();
  return parts;
}

function mobileJobMetadata(spec: PersistedJob): Pick<DownloadJob, "mobileBatch" | "mobileLegacyBatch" | "mobileMemoryWarning"> {
  if (spec.kind !== "batch" || !requiresManualArchiveSave()) return {};
  if (spec.mobileBatchPolicyVersion !== 1) return { mobileBatch: true, mobileLegacyBatch: true };
  if (spec.archiveMode === "stream") return { mobileBatch: true };
  const knownBytes = spec.files.reduce((sum, file) => sum + (isKnownDownloadSize(file.bytes) ? file.bytes : 0), 0);
  return {
    mobileBatch: true,
    ...(knownBytes > MOBILE_BATCH_BYTES ? { mobileMemoryWarning: "oversized-chart" as const }
      : spec.files.some((file) => !isKnownDownloadSize(file.bytes)) ? { mobileMemoryWarning: "unknown-size" as const } : {}),
  };
}
const activeJobIds = new Set<string>();
type SlotWaiter = { grant: () => void; cancel: () => void };
/** FIFO, so jobs start in the order the user added them. */
const slotWaiters: SlotWaiter[] = [];
/** Keep the next mobile group off disk until the confirmed group's checkpoints are gone. */
const mobileCleanupIds = new Set<string>();

function activeJobLimit(): number {
  return requiresManualArchiveSave() ? 1 : MAX_ACTIVE_JOBS;
}

function hasRetainedMobileBatch(): boolean {
  return requiresManualArchiveSave() && (mobileCleanupIds.size > 0 || useDownloadsStore.getState().jobs.some((job) =>
    job.mobileBatch && (job.status === "ready" || job.status === "success") &&
    (job.archives?.length ?? 0) > 0
  ));
}

function pumpJobQueue(): void {
  while (activeJobIds.size < activeJobLimit() && !hasRetainedMobileBatch() && slotWaiters.length > 0) {
    slotWaiters.shift()?.grant();
  }
}

/** Resolves when this job may start; rejects if it is aborted while waiting. */
function acquireJobSlot(id: string, signal: AbortSignal): Promise<void> {
  const abortReason = (): unknown =>
    signal.reason ?? new DOMException("Aborted", "AbortError");
  if (signal.aborted) {
    return Promise.reject(abortReason());
  }
  if (activeJobIds.size < activeJobLimit() && !hasRetainedMobileBatch()) {
    activeJobIds.add(id);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      signal.removeEventListener("abort", onAbort);
      const index = slotWaiters.indexOf(waiter);
      if (index >= 0) {
        slotWaiters.splice(index, 1);
      }
    };
    const waiter: SlotWaiter = {
      grant: () => {
        cleanup();
        activeJobIds.add(id);
        resolve();
      },
      cancel: () => {
        cleanup();
        reject(abortReason());
      },
    };
    const onAbort = (): void => waiter.cancel();
    signal.addEventListener("abort", onAbort, { once: true });
    slotWaiters.push(waiter);
  });
}

function releaseJobSlot(id: string): void {
  activeJobIds.delete(id);
  pumpJobQueue();
}

/** Test seam: the queue is module state, so it must reset between test cases. */
export function resetDownloadQueueForTests(): void {
  for (const waiter of [...slotWaiters]) {
    waiter.cancel();
  }
  slotWaiters.length = 0;
  activeJobIds.clear();
  mobileCleanupIds.clear();
  for (const id of preparedArchives.keys()) void releasePreparedArchives(id);
  for (const cleanups of archiveSaveCleanups.values()) for (const cleanup of cleanups) cleanup();
  archiveSaveCleanups.clear();
  queueGeneration += 1;
  batchPlanning.clear();
  fallbackInputs.clear();
  batchSelections.clear();
  batchSelectionWrites.clear();
  hydrated = false;
}

// Module-level (outside the store value) so they survive store updates but stay
// out of React's snapshot: the durable job spec and any in-flight abort handle.
const jobSpecs = new Map<string, PersistedJob>();
const batchSelections = new Map<string, PersistedBatchSelection>();
/** Desktop groups can finish together; every cohort write must retain both updates. */
const batchSelectionWrites = new Map<string, Promise<void>>();
// Large blobs live outside React snapshots. Retain until the user dismisses
// the job; an anchor click cannot tell us whether the browser saved anything.
const preparedArchives = new Map<string, Blob[]>();
const batchPlanning = new Map<string, Promise<string[]>>();
let queueGeneration = 0;
const fallbackInputs = new Map<string, Map<string, Blob>>();
/** A click is not proof of completion: dismissal preserves the existing 60s handoff. */
function releasePreparedArchives(id: string, preserveHandoff = false): Promise<void> {
  const blobs = preparedArchives.get(id) ?? [];
  preparedArchives.delete(id);
  const release = async (): Promise<void> => {
    await Promise.all(blobs.map((blob) => releaseArchiveBlob(blob)));
  };
  if (preserveHandoff) {
    const timer = setTimeout(() => { void release(); }, 60_000);
    if (typeof timer === "object" && "unref" in timer) timer.unref();
    return Promise.resolve();
  }
  return release();
}

/** Explicit confirmation may release mobile download URLs before their 60s fallback. */
const archiveSaveCleanups = new Map<string, Set<() => void>>();
const abortControllers = new Map<string, AbortController>();
/** Includes worker shutdown and any durable file callback already in flight. */
const activeRunPromises = new Map<string, Promise<void>>();
const restartingJobs = new Set<string>();
/** Byte samples for the smoothed transfer-rate estimate, keyed by job id. */
const speedSamples = new Map<string, { time: number; bytes: number; ema: number }>();
/** Routes this job has already failed on, so failover never retries a dead one. */
const jobTriedSources = new Map<string, Set<DownloadSourceId>>();
const jobAutoSwitchCounts = new Map<string, number>();
let hydrated = false;
let sourceProbePromise: Promise<void> | null = null;
/** Test seam: shrink the engine's retry backoff so failure paths settle fast. */
let engineRetryBaseDelayMs: number | undefined;

export function setDownloadRetryBaseDelayForTests(ms: number | undefined): void {
  engineRetryBaseDelayMs = ms;
}
const customSourceProbeVersions = new Map<CustomDownloadSourceId, number>();
let customSourceIdSequence = 0;

/** Minimum sampling window before updating the rate estimate. */
const SPEED_SAMPLE_MS = 500;
const ARCHIVE_PROGRESS_SAMPLE_MS = 100;
/** Gap between consecutive archive saves in a cross-version batch. */
const MULTI_SAVE_SPACING_MS = 250;
const SOURCE_PREFERENCE_KEY = "astrodx-download-source";
const CUSTOM_SOURCE_URL_KEY = "astrodx-custom-download-source";
const CUSTOM_SOURCES_KEY = "astrodx-custom-download-sources";
const FORMAT_PREFERENCE_KEY = "astrodx-download-format";
const BATCH_GROUPING_PREFERENCE_KEY = "astrodx-download-batch-grouping";
const MAIDATA_ALIASES_PREFERENCE_KEY = "astrodx-maidata-aliases";
const MAIDATA_PRECISE_LEVELS_PREFERENCE_KEY = "astrodx-maidata-precise-levels";

export type DownloadSourceProbeMap = Partial<
  Record<DownloadSourceId, DownloadSourceProbe>
>;

export function createInitialDownloadSourceProbes(
  customSources: readonly CustomDownloadSourceConfig[] = []
): DownloadSourceProbeMap {
  return Object.fromEntries(
    [
      ...DOWNLOAD_SOURCES.map((source) => source.id),
      ...customSources.map((source) => source.id),
    ].map((sourceId) => [
      sourceId,
      {
        state: "idle",
        latencyMs: null,
        measuredAt: null,
      } satisfies DownloadSourceProbe,
    ])
  ) as DownloadSourceProbeMap;
}

function sourceProbesAreFresh(
  probes: DownloadSourceProbeMap,
  customSources: readonly CustomDownloadSourceConfig[],
  now: number
): boolean {
  const sourceIds: DownloadSourceId[] = [
    ...DOWNLOAD_SOURCES.map((source) => source.id),
    ...customSources.map((source) => source.id),
  ];
  return sourceIds.every((sourceId) => {
    const measuredAt = probes[sourceId]?.measuredAt ?? null;
    return measuredAt !== null && now - measuredAt < DOWNLOAD_SOURCE_PROBE_TTL_MS;
  });
}

/** Reuse only a whole file representing the same logical resource across mirrors. */
export function reusablePersistedFile(
  file: { url: string },
  prior: PersistedFile | undefined,
  sourceBaseUrl?: string
): PersistedFile | undefined {
  if (prior?.complete !== true || prior.size !== prior.blob.size) {
    return undefined;
  }
  const knownSourceBaseUrls = [sourceBaseUrl ?? "", prior.sourceBaseUrl ?? ""];
  return canonicalDownloadResourceUrl(prior.url, knownSourceBaseUrls) ===
    canonicalDownloadResourceUrl(file.url, knownSourceBaseUrls)
    ? prior
    : undefined;
}

/** Paused/failed UI may show only durable whole files, never discarded prefixes. */
function completedCheckpointProgress(job: DownloadJob): Pick<
  DownloadJob,
  "completed" | "receivedBytes" | "totalBytes" | "fileProgress"
> {
  const fileProgress = job.fileProgress.map((file) =>
    // "skipped" is as final as "done": the mirror does not have the file, and
    // a resume must not present it as something still to fetch.
    file.status === "done" || file.status === "skipped"
      ? file
      : { name: file.name, received: 0, total: null, status: "pending" as const }
  );
  return {
    completed:
      job.kind === "single"
        ? fileProgress.filter((file) => file.status === "done").length
        : job.completed,
    // Aggregate paused/error progress falls back to completed file count. The
    // per-file rows still retain exact sizes for files marked done.
    receivedBytes: 0,
    totalBytes: 0,
    fileProgress,
  };
}

function saveSourcePreference(sourceId: DownloadSourceId): void {
  try {
    if (typeof localStorage === "undefined") {
      return;
    }
    localStorage.setItem(SOURCE_PREFERENCE_KEY, sourceId);
  } catch {
    // A blocked/private localStorage should not prevent downloads.
  }
}

function saveCustomSources(customSources: readonly CustomDownloadSourceConfig[]): void {
  try {
    if (typeof localStorage === "undefined") {
      return;
    }
    localStorage.setItem(
      CUSTOM_SOURCES_KEY,
      JSON.stringify({ version: 1, sources: customSources })
    );
    // The versioned collection is authoritative, including when empty. Remove
    // the legacy singleton so a deleted route cannot reappear on the next load.
    localStorage.removeItem(CUSTOM_SOURCE_URL_KEY);
  } catch {
    // A blocked/private localStorage should not prevent downloads.
  }
}

function normalizedCustomSourceRecord(
  value: unknown
): CustomDownloadSourceConfig | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id : "";
  const name =
    typeof record.name === "string"
      ? normalizeCustomDownloadSourceName(record.name)
      : null;
  const baseUrl =
    typeof record.baseUrl === "string"
      ? normalizeCustomDownloadSourceUrl(record.baseUrl)
      : null;
  if (!isCustomDownloadSourceId(id) || name === null || baseUrl === null) {
    return null;
  }
  return { id, name, baseUrl };
}

/**
 * Parses the versioned collection and migrates the former singleton only when
 * no new payload exists. An explicit empty collection must remain empty.
 */
export function parseStoredCustomSources(
  serialized: string | null,
  legacyUrl: string | null
): CustomDownloadSourceConfig[] {
  if (serialized !== null) {
    try {
      const payload = JSON.parse(serialized) as {
        version?: unknown;
        sources?: unknown;
      };
      if (payload.version !== 1 || !Array.isArray(payload.sources)) {
        return [];
      }
      const seen = new Set<CustomDownloadSourceId>();
      const sources: CustomDownloadSourceConfig[] = [];
      for (const value of payload.sources) {
        const source = normalizedCustomSourceRecord(value);
        if (source && !seen.has(source.id)) {
          seen.add(source.id);
          sources.push(source);
        }
      }
      return sources;
    } catch {
      return [];
    }
  }

  const baseUrl = normalizeCustomDownloadSourceUrl(legacyUrl ?? "");
  return baseUrl === null
    ? []
    : [
        {
          id: CUSTOM_DOWNLOAD_SOURCE_ID,
          name: "Custom",
          baseUrl,
        },
      ];
}

function loadCustomSources(): CustomDownloadSourceConfig[] {
  try {
    if (typeof localStorage === "undefined") {
      return [];
    }
    return parseStoredCustomSources(
      localStorage.getItem(CUSTOM_SOURCES_KEY),
      localStorage.getItem(CUSTOM_SOURCE_URL_KEY)
    );
  } catch {
    return [];
  }
}

function configuredDownloadSource(
  sourceId: string | null | undefined,
  customSources: readonly CustomDownloadSourceConfig[],
  fallbackBaseUrl?: string,
  fallbackName?: string
) {
  const normalizedId =
    sourceId === "custom" ? CUSTOM_DOWNLOAD_SOURCE_ID : sourceId;
  const configured = customSources.find((source) => source.id === normalizedId);
  return getSelectableDownloadSource(
    normalizedId,
    configured?.baseUrl ?? fallbackBaseUrl,
    configured?.name ?? fallbackName
  );
}

function loadSourcePreference(
  customSources: readonly CustomDownloadSourceConfig[]
): DownloadSourceId {
  try {
    if (typeof localStorage === "undefined") {
      return DEFAULT_DOWNLOAD_SOURCE_ID;
    }
    return configuredDownloadSource(
      localStorage.getItem(SOURCE_PREFERENCE_KEY),
      customSources
    ).id;
  } catch {
    return DEFAULT_DOWNLOAD_SOURCE_ID;
  }
}

function isArchiveFormat(value: string | null | undefined): value is ArchiveFormat {
  return ARCHIVE_FORMATS.some((format) => format === value);
}

function savePreferredFormat(format: ArchiveFormat): void {
  try {
    if (typeof localStorage === "undefined") {
      return;
    }
    localStorage.setItem(FORMAT_PREFERENCE_KEY, format);
  } catch {
    // A blocked/private localStorage should not prevent downloads.
  }
}

function loadPreferredFormat(): ArchiveFormat {
  try {
    if (typeof localStorage === "undefined") {
      return "adx";
    }
    const stored = localStorage.getItem(FORMAT_PREFERENCE_KEY);
    return isArchiveFormat(stored) ? stored : "adx";
  } catch {
    return "adx";
  }
}

function isBatchGrouping(value: string | null | undefined): value is BatchGrouping {
  return BATCH_GROUPINGS.some((grouping) => grouping === value);
}

function savePreferredBatchGrouping(grouping: BatchGrouping): void {
  try {
    if (typeof localStorage === "undefined") {
      return;
    }
    localStorage.setItem(BATCH_GROUPING_PREFERENCE_KEY, grouping);
  } catch {
    // A blocked/private localStorage should not prevent downloads.
  }
}

function loadPreferredBatchGrouping(): BatchGrouping {
  try {
    if (typeof localStorage === "undefined") {
      return "version";
    }
    const stored = localStorage.getItem(BATCH_GROUPING_PREFERENCE_KEY);
    return isBatchGrouping(stored) ? stored : "version";
  } catch {
    return "version";
  }
}

function saveBooleanPreference(key: string, value: boolean): void {
  try {
    if (typeof localStorage === "undefined") {
      return;
    }
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // A blocked/private localStorage should not prevent downloads.
  }
}

function loadBooleanPreference(key: string, fallback: boolean): boolean {
  try {
    if (typeof localStorage === "undefined") {
      return fallback;
    }
    const stored = localStorage.getItem(key);
    return stored === "1" ? true : stored === "0" ? false : fallback;
  } catch {
    return fallback;
  }
}

function createCustomSourceId(): CustomDownloadSourceId {
  const randomUuid =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${(++customSourceIdSequence).toString(36)}`;
  return `custom:${randomUuid}`;
}

/** Fraction 0–100, preferring byte-level totals and falling back to file counts. */
export function jobPercent(job: DownloadJob): number {
  if (job.totalBytes > 0) {
    return Math.min(100, Math.round((job.receivedBytes / job.totalBytes) * 100));
  }
  if (job.total > 0) {
    return Math.min(100, Math.round((job.completed / job.total) * 100));
  }
  return 0;
}

/** Roll-up of the jobs one batch surface started, for a single inline summary. */
export type DownloadJobsSummary = {
  /** `idle` = nothing started yet; a running job outranks a failed/paused one. */
  status: DownloadJob["status"] | "idle";
  percent: number;
  /** Jobs already finished successfully. */
  done: number;
  total: number;
};

export function summarizeDownloadJobs(
  jobs: readonly DownloadJob[]
): DownloadJobsSummary {
  if (jobs.length === 0) {
    return { status: "idle", percent: 0, done: 0, total: 0 };
  }
  const running = jobs.filter(
    (job) =>
      job.status === "queued" ||
      job.status === "packing" ||
      job.status === "archiving"
  );
  let status: DownloadJobsSummary["status"];
  if (running.length > 0) {
    // Anything still moving means the selection as a whole is still in flight,
    // even when a sibling has already failed.
    status = running.every((job) => job.status === "queued")
      ? "queued"
      : running.every((job) => job.status === "archiving")
        ? "archiving"
        : "packing";
  } else if (jobs.some((job) => job.status === "error")) {
    status = "error";
  } else if (jobs.some((job) => job.status === "paused")) {
    status = "paused";
  } else if (jobs.some((job) => job.status === "ready")) {
    status = "ready";
  } else {
    status = "success";
  }

  // Weight by file count so a 200-chart version doesn't count the same as a
  // 3-chart one. The count is known upfront and stays stable for the run.
  let weighted = 0;
  let weight = 0;
  for (const job of jobs) {
    const jobWeight = Math.max(1, job.total);
    const jobProgress =
      job.status === "success" ? 100 : job.status === "queued" ? 0 : jobPercent(job);
    weighted += jobProgress * jobWeight;
    weight += jobWeight;
  }

  return {
    status,
    percent: weight > 0 ? Math.round(weighted / weight) : 0,
    done: jobs.filter((job) => job.status === "success").length,
    total: jobs.length,
  };
}

/**
 * The HTTP status the engine stamped into a failure message, if any. The engine
 * and the store are separate modules with their own error classes; matching on
 * the message keeps the two decoupled and survives an error that crossed a
 * structured-clone boundary.
 */
export function downloadFailureStatus(message: string): number | null {
  const match = /\(HTTP (\d{3})\)/.exec(message);
  return match ? Number(match[1]) : null;
}

/** The failed URL, for the expandable detail block. */
export function downloadFailureUrl(message: string): string | null {
  const match = /File download failed: (\S+)/.exec(message);
  return match ? match[1] : null;
}

/** Coarse failure classification for a friendly, localized error message. */
export function classifyDownloadError(error: unknown): DownloadJob["errorKind"] {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "offline";
  }
  const message = error instanceof Error ? error.message : "";
  const status = downloadFailureStatus(message);
  if (status !== null) {
    // 408/425/429 exhausted their retries; that is congestion, not a missing
    // file, so it stays in the "try again" bucket rather than the 4xx one.
    if (status >= 500) {
      return "server";
    }
    if (status >= 400 && status !== 408 && status !== 425 && status !== 429) {
      return "missing";
    }
    return "network";
  }
  if (message.includes("download failed") || error instanceof TypeError) {
    return "network";
  }
  return "unknown";
}

/** A route change can only help when the current route is the thing failing. */
function isRoutableFailure(errorKind: DownloadJob["errorKind"]): boolean {
  return errorKind === "network" || errorKind === "server" || errorKind === "missing";
}

/**
 * Remaining milliseconds at the smoothed rate. Null whenever the answer would
 * be a guess: no measured total, no converged rate, or a total that the byte
 * extrapolation has already overshot.
 */
export function estimateDownloadEtaMs(
  receivedBytes: number,
  totalBytes: number,
  speedBps: number
): number | null {
  if (totalBytes <= 0 || speedBps < MIN_ETA_SPEED_BPS) {
    return null;
  }
  const remaining = totalBytes - receivedBytes;
  return remaining <= 0 ? null : Math.round((remaining / speedBps) * 1000);
}

export const useDownloadsStore = create<DownloadsState>((set, get) => {
  const patchJob = (id: string, patch: Partial<DownloadJob>): void => {
    set((state) => ({
      jobs: state.jobs.map((job) => (job.id === id ? { ...job, ...patch } : job)),
    }));
  };

  const upsertJob = (job: DownloadJob): void => {
    set((state) => {
      const exists = state.jobs.some((existing) => existing.id === job.id);
      return {
        jobs: exists
          ? state.jobs.map((existing) => (existing.id === job.id ? job : existing))
          : [...state.jobs, job],
      };
    });
  };

  const prepareSave = (id: string, blob: Blob, fileName: string): void => {
    const blobs = preparedArchives.get(id) ?? [];
    const index = blobs.length;
    blobs.push(blob);
    preparedArchives.set(id, blobs);
    const job = get().jobs.find((entry) => entry.id === id);
    patchJob(id, { archives: [...(job?.archives ?? []), {
      fileName, bytes: blob.size, requested: false, error: false,
    }] });
    if (!requiresManualArchiveSave()) get().saveArchive(id, index);
  };

  const finishDownload = async (spec: PersistedJob): Promise<void> => {
    const { id } = spec;
    const archives = get().jobs.find((entry) => entry.id === id)?.archives ?? [];
    const needsSave = archives.some((archive) => !archive.requested);
    patchJob(id, { status: needsSave ? "ready" : "success", etaMs: null });
    if (!needsSave && archives.length > 0) {
      void recordLibraryHandoff(spec);
    }
    // Checkpoints allow a reload to rebuild the output without refetching.
    await rememberCompletedJob(spec);
    jobTriedSources.delete(id);
    jobAutoSwitchCounts.delete(id);
  };

  /** Runs (or resumes) a job whose durable spec already lives in `jobSpecs`. */
  const runJob = async (id: string): Promise<void> => {
    const spec = jobSpecs.get(id);
    if (!spec) {
      return;
    }

    // Register the run before the first await. Otherwise a synchronous pause can
    // miss the controller while IndexedDB is loading and the stale run will
    // later race a source-switch restart.
    const controller = new AbortController();
    abortControllers.get(id)?.abort();
    abortControllers.set(id, controller);
    speedSamples.delete(id);
    const isCurrentRun = (): boolean =>
      abortControllers.get(id) === controller && !controller.signal.aborted;
    const patchCurrentJob = (patch: Partial<DownloadJob>): void => {
      if (isCurrentRun()) {
        patchJob(id, patch);
      }
    };
    patchJob(id, {
      // Surface the wait as its own state instead of a job that looks started
      // but never moves.
      status: activeJobIds.size < activeJobLimit() && !hasRetainedMobileBatch() ? "packing" : "queued",
      error: null,
      errorKind: null,
      errorDetail: null,
      speedBps: 0,
      etaMs: null,
      waitingForNetwork: false,
      archiveCurrentFile: null,
    });
    const triedSources = jobTriedSources.get(id) ?? new Set<DownloadSourceId>();
    triedSources.add(
      inferDownloadSourceId(spec.files, spec.sourceId, spec.sourceBaseUrl)
    );
    jobTriedSources.set(id, triedSources);

    let downloadedInputs: AdxArchiveInput[] = [];
    let holdsSlot = false;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    let previousBytes: number | undefined;
    let waitingForNetwork = false;
    const watchProgress = (receivedBytes: number) => {
      if (previousBytes === receivedBytes) return;
      previousBytes = receivedBytes;
      clearTimeout(stallTimer);
      if (waitingForNetwork) {
        waitingForNetwork = false;
        patchCurrentJob({ waitingForNetwork });
      }
      stallTimer = setTimeout(() => {
        if (!isCurrentRun()) return;
        speedSamples.delete(id);
        waitingForNetwork = true;
        patchCurrentJob({ waitingForNetwork, speedBps: 0, etaMs: null });
      }, 5000);
    };
    try {
      await acquireJobSlot(id, controller.signal);
      holdsSlot = true;
      if (!isCurrentRun()) {
        return;
      }
      patchCurrentJob({ status: "packing" });
      if (spec.archiveMode === "stream" && !await canStreamArchive(spec.files.reduce((sum, file) => sum + (file.bytes ?? 0), 0))) {
        if (isCurrentRun()) await replanBufferedJob(spec, controller.signal);
        return;
      }
      const persisted = await loadFilesForJob(id);
      if (!isCurrentRun()) {
        return;
      }
      const byName = new Map<string, PersistedFile>(
        persisted.map((file) => [file.name, file])
      );
      const inputs: DownloadFileInput[] = spec.files.map((file) => {
        const prior = reusablePersistedFile(
          file,
          byName.get(file.name),
          spec.sourceBaseUrl
        );
        return {
          name: file.name,
          url: file.url,
          completedBlob: fallbackInputs.get(id)?.get(file.name) ?? prior?.blob ?? null,
          optional: !spec.selection && isOptionalChartAssetFile(file.name),
        };
      });

      const completeByName = new Map(
        inputs
          .filter(
            (file): file is DownloadFileInput & { completedBlob: Blob } =>
              file.completedBlob !== null
          )
          .map((file) => [file.name, file.completedBlob])
      );
      patchCurrentJob({
        completed: completeByName.size,
        receivedBytes: 0,
        totalBytes: 0,
        totalBytesEstimated: false,
        etaMs: null,
        skippedFiles: [],
        fileProgress:
          spec.kind === "single"
            ? spec.files.map((file) => {
                const blob = completeByName.get(file.name);
                return blob
                  ? {
                      name: file.name,
                      received: blob.size,
                      total: blob.size,
                      status: "done" as const,
                    }
                  : {
                      name: file.name,
                      received: 0,
                      total: null,
                      status: "pending" as const,
                    };
              })
            : [],
      });

      const archiveInputs = await runMultiFileDownload(inputs, {
        concurrency: requiresManualArchiveSave() ? 2 : spec.kind === "batch" ? 6 : 4,
        signal: controller.signal,
        ...(engineRetryBaseDelayMs !== undefined
          ? { retryBaseDelayMs: engineRetryBaseDelayMs }
          : {}),
        onFileComplete: async (file, completed, total) => {
          // The engine calls this only after receiving the entire file. Awaiting
          // the write ensures archive cleanup cannot race a late checkpoint.
          if (!isCurrentRun()) {
            return;
          }
          // Rewriting an IndexedDB Blob into its own record can invalidate
          // WebKit's backing file. Existing complete checkpoints need no write.
          if (!reusablePersistedFile(file, byName.get(file.name), spec.sourceBaseUrl)) {
            await persistFile({
              key: fileKey(id, file.name),
              jobId: id,
              name: file.name,
              url: file.url,
              ...(spec.sourceBaseUrl ? { sourceBaseUrl: spec.sourceBaseUrl } : {}),
              complete: true,
              size: file.blob.size,
              blob: file.blob,
            });
          }
          if (!isCurrentRun()) {
            return;
          }
          const current = get().jobs.find((job) => job.id === id);
          patchCurrentJob({
            completed,
            total,
            fileProgress:
              current?.kind === "single"
                ? current.fileProgress.map((progress) =>
                    progress.name === file.name
                      ? {
                          name: progress.name,
                          received: file.blob.size,
                          total: file.blob.size,
                          status: "done" as const,
                        }
                      : progress
                  )
                : [],
          });
          if (spec.archiveMode === "stream") {
            const checkpoint = reusablePersistedFile(file, await loadCheckpointFile(id, file.name), spec.sourceBaseUrl);
            const blob = checkpoint?.blob ?? file.blob;
            downloadedInputs.push({name: file.name, blob});
            if (!checkpoint) throw new ArchiveStorageUnavailableError();
            return blob;
          }
        },
        onFileSkipped: (skipped) => {
          if (!isCurrentRun()) {
            return;
          }
          const current = get().jobs.find((job) => job.id === id);
          patchCurrentJob({
            skippedFiles: [...(current?.skippedFiles ?? []), skipped],
          });
        },
        onBytes: (receivedBytes, totalBytes, totalBytesEstimated) => {
          if (!isCurrentRun()) {
            return;
          }
          watchProgress(receivedBytes);
          const now = Date.now();
          const sample = speedSamples.get(id);
          if (!sample) {
            speedSamples.set(id, { time: now, bytes: receivedBytes, ema: 0 });
            patchCurrentJob({ receivedBytes, totalBytes, totalBytesEstimated });
            return;
          }
          const elapsed = now - sample.time;
          if (elapsed >= SPEED_SAMPLE_MS) {
            const instant = ((receivedBytes - sample.bytes) / elapsed) * 1000;
            const ema = sample.ema === 0 ? instant : sample.ema * 0.7 + instant * 0.3;
            speedSamples.set(id, { time: now, bytes: receivedBytes, ema });
            const speedBps = Math.max(0, ema);
            patchCurrentJob({
              receivedBytes,
              totalBytes,
              totalBytesEstimated,
              speedBps,
              // Recomputed only on a rate sample: an ETA that re-derives on
              // every chunk jitters by whole seconds and is unreadable.
              etaMs: estimateDownloadEtaMs(receivedBytes, totalBytes, speedBps),
            });
            return;
          }
          patchCurrentJob({ receivedBytes, totalBytes, totalBytesEstimated });
        },
        onFileProgress:
          spec.kind === "single"
            ? (fileProgress) => patchCurrentJob({ fileProgress })
            : undefined,
      });
      if (!isCurrentRun()) {
        return;
      }

      clearTimeout(stallTimer);

      const directFile = directFileName(spec);
      if (directFile) {
        const [input] = archiveInputs;
        if (!input || input.name !== directFile) throw new Error("Missing selected file");
        let blob = input.blob;
        if (directFile === "maidata.txt" && spec.selection?.slots) {
          // Preserve the original BOM, credits, level spelling and title. Only
          // remove unselected difficulty fields, never apply archive rewrites.
          const original = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(await blob.arrayBuffer());
          const filtered = selectSimai(original, spec.selection.slots);
          if (filtered !== original) blob = new Blob([filtered], { type: "text/plain;charset=utf-8" });
        }
        if (!isCurrentRun()) return;
        prepareSave(id, blob, directFile);
        await finishDownload(spec);
        return;
      }

      // Normalize `&title` kind markers into spaced prefixes ("[SD] ", utage
      // "[即]…" → "[即] …") so same-named charts stay tellable apart in
      // AstroDX's level list, and apply the device-local maidata options (alias
      // tail, display-level constants). Pack-time only: the checkpoints
      // persisted above and the served files keep the original.
      //
      // The options are read here, not at job start: they shape the written
      // file rather than the transfer, so a setting flipped while a batch is
      // still queued is the one the user expects to see applied. The alias
      // manifest is best effort — a download that took minutes must not fail
      // over a cosmetic fetch, so a miss packs without aliases.
      const { maidataAliases, maidataPreciseLevels } = get();
      let aliasesByShortId: PackableAliasIndex | null = null;
      if (maidataAliases && archiveInputs.some(input => /(?:^|\/)maidata\.txt$/.test(input.name))) {
        try {
          aliasesByShortId = await loadPackableAliasIndex();
        } catch (error) {
          console.warn("Alias manifest unavailable; packing without aliases.", error);
        }
        if (!isCurrentRun()) {
          return;
        }
      }
      downloadedInputs = archiveInputs;
      const packedInputs = await packMaidataInputs(archiveInputs, {
        aliasesByShortId,
        preciseLevels: maidataPreciseLevels,
      });
      // Only filter the outgoing copy. Checkpoints stay complete and reusable.
      const slots = spec.selection?.slots;
      if (slots) {
        const i = packedInputs.findIndex(input => input.name === "maidata.txt");
        if (i < 0) throw new Error("Missing selected maidata");
        const input = packedInputs[i];
        const text = selectSimai(await input.blob.text(), slots);
        packedInputs[i] = { ...input, blob: new Blob([text]) };
      }
      if (!isCurrentRun()) {
        return;
      }

      // All bytes are on hand; building the archive can take a while for big
      // batches, so surface it as its own phase instead of a full, frozen bar.
      const archiveTotalBytes = packedInputs.reduce((sum, input) => sum + input.blob.size, 0);
      await releasePreparedArchives(id, get().jobs.find((job) => job.id === id)?.archives?.some((archive) => archive.requested));
      patchCurrentJob({
        status: "archiving",
        archives: [],
        completed: 0,
        total: archiveInputs.length,
        receivedBytes: 0,
        totalBytes: archiveTotalBytes,
        totalBytesEstimated: false,
        speedBps: 0,
        etaMs: null,
        archiveCurrentFile: null,
      });

      let lastArchiveProgressAt = 0;
      const onArchiveProgress = (progress: ArchiveProgress): void => {
        if (!isCurrentRun()) {
          return;
        }
        const now = Date.now();
        const isFinal =
          progress.completedFiles >= progress.totalFiles &&
          progress.writtenBytes >= progress.totalBytes;
        if (!isFinal && now - lastArchiveProgressAt < ARCHIVE_PROGRESS_SAMPLE_MS) {
          return;
        }
        lastArchiveProgressAt = now;
        patchCurrentJob({
          completed: progress.completedFiles,
          total: progress.totalFiles,
          receivedBytes: progress.writtenBytes,
          totalBytes: progress.totalBytes,
          archiveCurrentFile: progress.currentFile,
          speedBps: 0,
        });
      };

      const format = spec.format as ArchiveFormat;
      // Archive codecs are only needed once bytes are actually being packed.
      // Loading them here instead of at module scope keeps them out of the
      // shared chunk that every page pays for just to render a download button.
      const { buildArchiveBlob, buildNestedArchiveBlob } = await import("@/lib/adx-archive");
      if (!isCurrentRun()) {
        return;
      }
      // Chart dirs may predate the id-prefix naming (stale cached specs,
      // persisted jobs, history reruns); heal them from each chart's own
      // maidata so replays cannot reintroduce the same-name overwrite bug.
      const healDir = async (dir: string, maidataName: string): Promise<string> => {
        const maidata = packedInputs.find((input) => input.name === maidataName);
        return maidata ? chartDirWithMaidataId(dir, await maidata.blob.text()) : dir;
      };
      if (spec.kind === "batch") {
        const dirByIndex = await Promise.all(
          (spec.dirByIndex ?? []).map((dir, index) => healDir(dir, `${index}/maidata.txt`))
        );
        if (!isCurrentRun()) {
          return;
        }
        // Save each group separately and split large ZIP/ADX groups by size.
        // Archives build sequentially with cumulative progress across the set.
        const charts = regroupBatch(packedInputs, dirByIndex, spec.groupByIndex ?? []);
        const groups = splitBatchArchives(charts, spec.title, format, spec.archiveMode === "stream");
        let fileOffset = 0;
        let byteOffset = 0;
        for (const [groupIndex, group] of groups.entries()) {
          const groupFiles = group.charts.reduce((sum, chart) => sum + chart.files.length, 0);
          const groupBytes = group.charts.reduce(
            (sum, chart) => sum + chart.files.reduce((inner, file) => inner + file.blob.size, 0),
            0
          );
          const blob = await buildNestedArchiveBlob(
            group.charts,
            format as BatchArchiveFormat,
            undefined,
            (progress) =>
              onArchiveProgress({
                completedFiles: fileOffset + progress.completedFiles,
                totalFiles: packedInputs.length,
                writtenBytes: byteOffset + progress.writtenBytes,
                totalBytes: archiveTotalBytes,
                currentFile: progress.currentFile,
              }),
            undefined,
            { signal: controller.signal, requireDisk: spec.archiveMode === "stream", useDisk: spec.archiveMode !== "buffered" }
          );
          if (!isCurrentRun()) {
            await releaseArchiveBlob(blob);
            return;
          }
          prepareSave(id, blob, getArchiveDownloadFileName(group.name, format));
          fileOffset += groupFiles;
          byteOffset += groupBytes;
          // Space out the save clicks so browsers don't drop back-to-back
          // programmatic downloads (small versions can archive in a few ms).
          if (groupIndex < groups.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, MULTI_SAVE_SPACING_MS));
            if (!isCurrentRun()) {
              return;
            }
          }
        }
      } else {
        const dirName = await healDir(spec.title, "maidata.txt");
        if (!isCurrentRun()) {
          return;
        }
        const archiveBlob = spec.groupDir
          ? await buildNestedArchiveBlob(
              [{ name: dirName, groupDir: spec.groupDir, files: packedInputs }],
              format,
              undefined,
              onArchiveProgress,
              undefined,
              { signal: controller.signal }
            )
          : await buildArchiveBlob(packedInputs, format, dirName, onArchiveProgress, undefined, { signal: controller.signal });
        if (!isCurrentRun()) {
          await releaseArchiveBlob(archiveBlob);
          return;
        }
        prepareSave(id, archiveBlob, getArchiveDownloadFileName(dirName, format));
      }

      if (!isCurrentRun()) {
        return;
      }
      await finishDownload(spec);
    } catch (caughtError) {
      let error = caughtError;
      if (error instanceof ArchiveStorageUnavailableError && spec.kind === "batch" && spec.archiveMode === "stream" && isCurrentRun()) {
        try { await replanBufferedJob(spec, controller.signal, downloadedInputs); return; }
        catch (fallbackError) { error = fallbackError; }
      }
      // An abort comes from pause() (which already kept whole-file checkpoints),
      // dismiss(), or a newer run for this same id.
      if (!isCurrentRun()) {
        return;
      }
      const current = get().jobs.find((job) => job.id === id);
      const message = error instanceof Error ? error.message : "Unknown error";
      const errorKind = classifyDownloadError(error);
      const status = downloadFailureStatus(message);
      const failedUrl = downloadFailureUrl(message);
      patchJob(id, {
        ...(current ? completedCheckpointProgress(current) : {}),
        status: "error",
        error: message,
        errorKind,
        errorDetail: failedUrl
          ? status === null
            ? failedUrl
            : `HTTP ${status} · ${failedUrl}`
          : message,
        speedBps: 0,
        etaMs: null,
        archiveCurrentFile: null,
      });
      // Only after the failure is fully visible: if a healthy mirror exists the
      // job hops onto it by itself, and the user sees the switch rather than a
      // dead end behind a wordless ⇄ icon.
      maybeFailOverToAnotherSource(id, errorKind);
    } finally {
      clearTimeout(stallTimer);
      // Hand the slot to the next queued job before anything else can await.
      if (holdsSlot) {
        releaseJobSlot(id);
      }
      // A stale run must never clear the controller or speed samples belonging
      // to the replacement run that superseded it.
      if (abortControllers.get(id) === controller) {
        abortControllers.delete(id);
        speedSamples.delete(id);
      }
    }
  };

  /**
   * Files are keyed to whichever mirror they were fetched from, so the history
   * entry stores the spec canonicalized back to the catalog origin: re-running
   * it months later must honour the route selected *then*, not the dead mirror
   * the original run happened to use.
   */
  const rememberHistory = async (spec: PersistedJob, key: string): Promise<void> => {
    const entry: DownloadHistoryEntry = {
      key,
      job: {
        ...spec,
        files: spec.files.map((file) => ({
          ...file,
          url: canonicalDownloadResourceUrl(file.url, [spec.sourceBaseUrl ?? ""]),
        })),
      },
      finishedAt: Date.now(),
      fileCount: spec.files.length,
    };
    await recordHistory(entry);
    set((state) => ({
      history: [entry, ...state.history.filter((old) => old.key !== entry.key)].slice(
        0,
        MAX_DOWNLOAD_HISTORY
      ),
    }));
  };

  const enqueueSelectionWrite = (id: string, task: () => Promise<void>): Promise<void> => {
    const previous = batchSelectionWrites.get(id) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    batchSelectionWrites.set(id, next);
    void next.finally(() => {
      if (batchSelectionWrites.get(id) === next) batchSelectionWrites.delete(id);
    }).catch(() => {});
    return next;
  };

  const persistSelectionProgress = (selection: PersistedBatchSelection): Promise<void> =>
    enqueueSelectionWrite(selection.id, async () => {
      // Dismissing an unfinished child abandons whole-selection history; a
      // queued write must not resurrect it after cancellation.
      if (!batchSelections.has(selection.id)) return;
      try { await persistBatchSelection(selection); }
      catch { set({ checkpointsUnavailable: true }); }
      if (selection.completedJobIds.length !== selection.jobIds.length || !batchSelections.has(selection.id)) return;
      // Stable key recovers the crash between history write and cohort deletion
      // without producing duplicate entries on the next page load.
      await rememberHistory(selection.job, `selection:${selection.id}`);
      batchSelections.delete(selection.id);
      await deleteBatchSelection(selection.id);
    });

  const abandonSelection = (spec: PersistedJob | undefined): void => {
    if (!spec?.batchSelectionId) return;
    const selection = batchSelections.get(spec.batchSelectionId);
    if (!selection || selection.completedJobIds.includes(spec.id)) return;
    batchSelections.delete(selection.id);
    void enqueueSelectionWrite(selection.id, () => deleteBatchSelection(selection.id));
  };

  const recordLibraryHandoff = (spec: PersistedJob): Promise<void> => {
    // A completed selection must not block the next selection after a reload.
    // Only mark the checkpoint, so a history replay starts a fresh request.
    if (spec.selection && jobSpecs.get(spec.id) === spec) {
      void persistJob({ ...spec, saveRequested: true }).catch(() => {});
    }
    const skipped = new Set(get().jobs.find((job) => job.id === spec.id)?.skippedFiles.map((file) => file.name));
    return recordLibraryDownload({ ...spec, files: spec.files.filter((file) => !skipped.has(file.name)) });
  };

  const rememberCompletedJob = async (spec: PersistedJob): Promise<void> => {
    if (!spec.batchSelectionId) {
      await rememberHistory(spec, `${spec.id}@${Date.now().toString(36)}`);
      return;
    }
    const selection = batchSelections.get(spec.batchSelectionId);
    // A canceled cohort must never fall back to recording partial children.
    if (!selection || selection.completedJobIds.includes(spec.id)) return;
    const next = { ...selection, completedJobIds: [...selection.completedJobIds, spec.id] };
    // Update synchronously before yielding, so simultaneous desktop finishes
    // and an immediate save/release both see the completed child's contribution.
    batchSelections.set(selection.id, next);
    await persistSelectionProgress(next);
  };

  /**
   * Moves an interrupted job to another mirror, keeping every whole file it
   * already holds. `rememberPreference` is what separates a deliberate user
   * switch (which should become the new default route) from the automatic
   * failover below (which must not touch the user's setting).
   */
  const restartJobWithSource = (
    id: string,
    sourceId: DownloadSourceId,
    rememberPreference: boolean
  ): void => {
    const job = get().jobs.find((entry) => entry.id === id);
    const spec = jobSpecs.get(id);
    if (
      !job ||
      !spec ||
      (job.status !== "paused" && job.status !== "error") ||
      restartingJobs.has(id)
    ) {
      return;
    }

    const nextSource = configuredDownloadSource(sourceId, get().customSources);
    const previousSourceId = inferDownloadSourceId(
      spec.files,
      spec.sourceId,
      spec.sourceBaseUrl
    );
    const restartedSpec: PersistedJob = {
      ...spec,
      sourceId: nextSource.id,
      sourceBaseUrl: nextSource.baseUrl,
      sourceName: nextSource.name,
      createdAt: Date.now(),
      files: rerouteDownloadFiles(
        spec.files,
        previousSourceId,
        nextSource.id,
        spec.sourceBaseUrl,
        nextSource.baseUrl
      ),
    };

    restartingJobs.add(id);
    if (rememberPreference) {
      set({ selectedSourceId: nextSource.id });
      saveSourcePreference(nextSource.id);
    }
    void (async () => {
      try {
        await enqueueLifecycle(id, async () => {
          const current = get().jobs.find((entry) => entry.id === id);
          if (
            !current ||
            jobSpecs.get(id) !== spec ||
            (current.status !== "paused" && current.status !== "error")
          ) {
            return;
          }
          // Update the routed spec and discard only legacy/incomplete records.
          // Whole files survive because the mirror path identifies the same
          // logical archive input regardless of which host supplied it.
          await replaceJobKeepingCompletedFiles(restartedSpec);
          // dismiss() can queue while the replacement transaction is open.
          // Recheck the generation before exposing/starting the routed spec.
          if (
            get().jobs.some((entry) => entry.id === id) &&
            jobSpecs.get(id) === spec
          ) {
            beginJob(restartedSpec, false);
          }
        });
      } catch (error) {
        const current = get().jobs.find((entry) => entry.id === id);
        if (current && jobSpecs.get(id) === spec) {
          patchJob(id, {
            status: "error",
            error: error instanceof Error ? error.message : "Unknown error",
            errorKind: classifyDownloadError(error),
          });
        }
      } finally {
        restartingJobs.delete(id);
      }
    })();
  };

  const maybeFailOverToAnotherSource = (
    id: string,
    errorKind: DownloadJob["errorKind"]
  ): void => {
    if (!isRoutableFailure(errorKind)) {
      return;
    }
    const switches = jobAutoSwitchCounts.get(id) ?? 0;
    if (switches >= MAX_AUTO_SOURCE_SWITCHES) {
      return;
    }
    const next = pickFailoverDownloadSource(
      get().sourceProbes,
      [...(jobTriedSources.get(id) ?? [])],
      get().customSources
    );
    if (next === null) {
      return;
    }
    jobAutoSwitchCounts.set(id, switches + 1);
    patchJob(id, { autoSwitchedTo: next });
    // `false` for the preference: an automatic recovery must not silently
    // rewrite the default route the user picked in settings.
    restartJobWithSource(id, next, false);
  };

  /** Serialize all persistence/run transitions that target the same stable id. */
  const enqueueLifecycle = (
    id: string,
    task: () => void | Promise<void>
  ): Promise<void> => {
    const previous = activeRunPromises.get(id);
    const queued = (async () => {
      try {
        await previous;
      } catch {
        // A lifecycle operation must not strand later cleanup/restarts merely
        // because the prior persistence adapter rejected.
      }
      await task();
    })();
    activeRunPromises.set(id, queued);
    const clear = (): void => {
      if (activeRunPromises.get(id) === queued) {
        activeRunPromises.delete(id);
      }
    };
    void queued.then(clear, clear);
    return queued;
  };

  /** Queue a run, including its spec write, behind the prior id generation. */
  const startRun = (
    id: string,
    startedAt: number,
    expectedSpec: PersistedJob,
    persistSpec: boolean,
    startAfter?: Promise<void>
  ): Promise<void> => {
    return enqueueLifecycle(id, async () => {
      if (startAfter) await startAfter.catch(() => {});
      const waiting = get().jobs.find(job => job.id === id);
      if (startAfter && waiting?.status === "queued" && jobSpecs.get(id) === expectedSpec) patchJob(id, {status: "packing"});
      const isRequestedRun = (): boolean => {
        const job = get().jobs.find((entry) => entry.id === id);
        return Boolean(
          job &&
            job.status === "packing" &&
            job.startedAt === startedAt &&
            jobSpecs.get(id) === expectedSpec
        );
      };
      if (!isRequestedRun()) {
        return;
      }
      if (persistSpec) {
        try {
          await persistJob(expectedSpec);
        } catch {
          // IndexedDB recovery is best-effort; an unavailable database should
          // not prevent the current browser session from downloading.
        }
      }
      if (isRequestedRun()) {
        await runJob(id);
      }
    });
  };

  const beginJob = (spec: PersistedJob, persistSpec = true, startAfter?: Promise<void>): void => {
    const existing = get().jobs.find((job) => job.id === spec.id)?.status;
    if (existing === "queued" || existing === "packing" || existing === "archiving") {
      return;
    }
    const inferredSourceId = inferDownloadSourceId(
      spec.files,
      spec.sourceId,
      spec.sourceBaseUrl
    );
    const source = getSelectableDownloadSource(
      inferredSourceId,
      spec.sourceBaseUrl,
      spec.sourceName
    );
    const sourceId = source.id;
    const sourcedSpec: PersistedJob = {
      ...spec,
      sourceId,
      sourceBaseUrl: source.baseUrl,
      sourceName: source.name,
    };
    jobSpecs.set(sourcedSpec.id, sourcedSpec);
    void releasePreparedArchives(sourcedSpec.id, get().jobs.find((job) => job.id === sourcedSpec.id)?.archives?.some((archive) => archive.requested));
    const startedAt = Date.now();
    upsertJob({
      id: sourcedSpec.id,
      kind: sourcedSpec.kind,
      directFile: directFileName(sourcedSpec),
      ...mobileJobMetadata(sourcedSpec),
      ...(sourcedSpec.fallbackParentId ? { fallbackParentId: sourcedSpec.fallbackParentId } : {}),
      title: sourcedSpec.title,
      sourceId,
      sourceBaseUrl: source.baseUrl,
      sourceName: source.name,
      format: sourcedSpec.format as ArchiveFormat,
      status: startAfter ? "queued" : "packing",
      completed: 0,
      total: sourcedSpec.files.length,
      receivedBytes: 0,
      totalBytes: 0,
      totalBytesEstimated: false,
      speedBps: 0,
      etaMs: null,
      fileProgress:
        sourcedSpec.kind === "single"
          ? sourcedSpec.files.map((file) => ({
              name: file.name,
              received: 0,
              total: null,
              status: "pending",
            }))
          : [],
      archiveCurrentFile: null,
      error: null,
      errorKind: null,
      errorDetail: null,
      skippedFiles: [],
      // Preserved across a reroute so the "已自动切换到 X" note survives the
      // restart that the switch itself performs.
      autoSwitchedTo: get().jobs.find((job) => job.id === spec.id)?.autoSwitchedTo ?? null,
      startedAt,
    });
    void startRun(sourcedSpec.id, startedAt, sourcedSpec, persistSpec, startAfter);
  };

  /** Reuse durable loose files; a failed large output must never become a large Blob. */
  const replanBufferedJob = async (spec: PersistedJob, signal: AbortSignal, downloaded: AdxArchiveInput[] = []): Promise<void> => {
    const cached = await loadFilesForJob(spec.id);
    throwIfArchiveAborted(signal);
    const sourceBlobs = new Map(downloaded.map(file => [file.name, file.blob]));
    for (const file of cached) if (file.complete) sourceBlobs.set(file.name, file.blob);
    const sourceByUrl = new Map(spec.files.map(file => [file.url, sourceBlobs.get(file.name)]));
    const measuredSpec = {...spec, files: spec.files.map(file => ({...file,
      ...(sourceBlobs.has(file.name) ? {bytes: sourceBlobs.get(file.name)!.size} : {}),
    }))};
    const charts = batchChartsFromSpec(measuredSpec);
    if (!charts) throw new Error("Cannot split this batch layout");
    const parts = splitSmallChartSpecs(charts);
    const children = parts.map((part, index): PersistedJob => ({
      ...spec, id: index === 0 ? spec.id : `${spec.id}#small:${crypto.randomUUID()}`,
      title: parts.length === 1 ? spec.title : `${spec.title} (${index + 1})`,
      archiveMode: "buffered", mobileBatchPolicyVersion: 1,
      fallbackParentId: spec.fallbackParentId ?? spec.id,
      files: part.flatMap((chart, chartIndex) => chart.files.map(file => ({...file, name: `${chartIndex}/${file.name}`}))),
      dirByIndex: part.map(chart => chart.dir), groupByIndex: part.map(chart => chart.groupDir ?? ""),
    }));
    // Copy checkpoints before changing the live queue. Save only references to
    // existing Blobs; when persistence is unavailable the current session keeps
    // a seed for the child rather than downloading the BGA again.
    const createdIds: string[] = [];
    try {
      for (const child of children) {
        throwIfArchiveAborted(signal);
        const seeds = new Map<string, Blob>();
        for (const file of child.files) {
          const blob = sourceByUrl.get(file.url);
          if (!blob) continue;
          try {
            if (!reusablePersistedFile(file, await loadCheckpointFile(child.id, file.name), child.sourceBaseUrl)) {
              await persistFile({key: fileKey(child.id, file.name), jobId: child.id, name: file.name,
                url: file.url, sourceBaseUrl: child.sourceBaseUrl, complete: true, size: blob.size, blob});
            }
            if (!reusablePersistedFile(file, await loadCheckpointFile(child.id, file.name), child.sourceBaseUrl)) seeds.set(file.name, blob);
          } catch { seeds.set(file.name, blob); }
        }
        createdIds.push(child.id);
        await persistJob(child);
        if (seeds.size) fallbackInputs.set(child.id, seeds);
      }
      throwIfArchiveAborted(signal);
      if (jobSpecs.get(spec.id) !== spec) return;
      const selection = spec.batchSelectionId ? batchSelections.get(spec.batchSelectionId) : undefined;
      if (selection) {
        const updated = {...selection, jobIds: selection.jobIds.flatMap(id => id === spec.id ? children.map(child => child.id) : [id])};
        batchSelections.set(updated.id, updated);
        await persistSelectionProgress(updated);
      }
      throwIfArchiveAborted(signal);
      await releasePreparedArchives(spec.id);
      patchJob(spec.id, {status: "paused"});
      // The first child keeps the public id; its lifecycle waits for this run.
      beginJob(children[0]);
      const firstRun = activeRunPromises.get(spec.id);
      for (const child of children.slice(1)) beginJob(child, true, firstRun);
    } catch (error) {
      for (const id of createdIds) if (id !== spec.id) { fallbackInputs.delete(id); await deleteJob(id); }
      throw error;
    }
  };

  const planBatch = async (params: StartBatchParams): Promise<string[]> => {
    const {
    id,
    title,
    charts,
    includeVideo,
    format,
    sourceId,
    sourceBaseUrl,
    sourceName,
    grouping,
    individual = false,
    } = params;
    const generation = queueGeneration;
    const existingSelection = batchSelections.get(id);
    if (existingSelection) return [...existingSelection.jobIds];
    const selectedSource = sourceBaseUrl ? getSelectableDownloadSource(sourceId ?? get().selectedSourceId, sourceBaseUrl, sourceName) : configuredDownloadSource(
      sourceId ?? get().selectedSourceId,
      get().customSources
    );
    const batchGrouping = grouping ?? get().preferredBatchGrouping;
    const batchFormat = format ?? get().preferredFormat;
    const mobile = requiresManualArchiveSave();
    const selectedCharts = routeChartDownloadSpecs(charts, selectedSource.id, selectedSource.baseUrl)
      .map((chart) => ({ ...chart, files: chart.files.filter((file) => includeVideo || !isChartVideoFile(file.name)) }))
      .filter((chart) => chart.files.length > 0);
    const groups = new Map<string, ChartDownloadSpec[]>();
    for (const chart of selectedCharts) {
      const groupDir = individual ? String(groups.size) : chartGroupingDir(chart, batchGrouping);
      const bucket = groups.get(groupDir) ?? [];
      bucket.push(chart);
      groups.set(groupDir, bucket);
    }
    const batches: {groupDir: string; charts: ChartDownloadSpec[]; part: number; parts: number; stream: boolean}[] = [];
    for (const [groupDir, groupCharts] of groups) {
      const known = groupCharts.every(chart => chart.files.every(file => isKnownDownloadSize(file.bytes)));
      const inputBytes = groupCharts.reduce((sum, chart) => sum + chart.files.reduce((n, file) => n + (file.bytes ?? 0), 0), 0);
      const stream = batchFormat !== "tar.gz" && known && await canStreamArchive(inputBytes);
      if (generation !== queueGeneration) return [];
      const parts = stream || !mobile ? [groupCharts] : splitSmallChartSpecs(groupCharts);
      batches.push(...parts.map((charts, part) => ({groupDir, charts, part, parts: parts.length, stream})));
    }
    if (!batches.length) return [];
    const createdAt = Date.now();
    const makeSpec = (jobId: string, jobTitle: string, jobCharts: ChartDownloadSpec[]): PersistedJob => {
      const groupByIndex = jobCharts.map((chart) => chartGroupingDir(chart, batchGrouping));
      return {
        id: jobId, kind: "batch", title: jobTitle,
        ...(individual ? { individual: true } : {}),
        format: batchFormat, createdAt,
        sourceId: selectedSource.id, sourceBaseUrl: selectedSource.baseUrl,
        ...(selectedSource.name ? { sourceName: selectedSource.name } : {}),
        files: jobCharts.flatMap((chart, index) => chart.files.map((file) => ({
          name: `${index}/${file.name}`, url: file.url,
          ...(file.bytes !== undefined ? { bytes: file.bytes } : {}),
        }))),
        dirByIndex: jobCharts.map((chart) => chart.dir),
        ...(groupByIndex.some(Boolean) ? { groupByIndex } : {}),
      };
    };
    const specs = batches.map(({ groupDir, charts: groupCharts, part, parts, stream }, index) => {
      const groupTitle = individual ? groupCharts[0].dir : groups.size === 1 ? title : groupDir || title;
      return {
        ...makeSpec(batches.length === 1 ? id : `${id}#${index}`, parts === 1 ? groupTitle : `${groupTitle} (${part + 1})`, groupCharts),
        batchSelectionId: id,
        archiveMode: stream ? "stream" as const : "buffered" as const,
        ...(mobile ? { mobileBatchPolicyVersion: 1 as const } : {}),
      };
    });
    // One original selection occupies one history entry even when a phone
    // needs dozens of parts. Its pure progress survives releasing child caches.
    const selection: PersistedBatchSelection = {
      id, job: makeSpec(id, title, selectedCharts),
      jobIds: specs.map((spec) => spec.id), completedJobIds: [],
    };
    batchSelections.set(id, selection);
    void persistSelectionProgress(selection);
    for (const spec of specs) beginJob(spec);
    return [...selection.jobIds];
  };

  return {
    jobs: [],
    selectedSourceId: DEFAULT_DOWNLOAD_SOURCE_ID,
    customSources: [],
    preferredFormat: "adx",
    preferredBatchGrouping: "version",
    maidataAliases: false,
    maidataPreciseLevels: true,
    sourceProbes: createInitialDownloadSourceProbes(),
    presented: {},
    bottomBars: 0,
    history: [],
    checkpointsUnavailable: false,
    checkpointsBlocked: false,

    startSingle: ({
      id,
      selection,
      title,
      files,
      groupDir,
      includeVideo,
      format,
      sourceId,
    }) => {
      const selectedSource = configuredDownloadSource(
        sourceId ?? get().selectedSourceId,
        get().customSources
      );
      const routedFiles = routeDownloadFiles(
        files,
        selectedSource.id,
        selectedSource.baseUrl
      );
      const selected = includeVideo
        ? routedFiles
        : routedFiles.filter((file) => !isChartVideoFile(file.name));
      if (selected.length === 0) {
        return;
      }
      beginJob({
        id,
        kind: "single",
        ...(selection ? { selection } : {}),
        title,
        format: format ?? get().preferredFormat,
        createdAt: Date.now(),
        sourceId: selectedSource.id,
        sourceBaseUrl: selectedSource.baseUrl,
        ...(selectedSource.name ? { sourceName: selectedSource.name } : {}),
        files: selected.map((file) => ({ name: file.name, url: file.url })),
        ...(groupDir ? { groupDir } : {}),
      });
    },

    startBatch: (params) => {
      const pending = batchPlanning.get(params.id);
      if (pending) return pending;
      const plan = planBatch(params);
      batchPlanning.set(params.id, plan);
      void plan.finally(() => {
        if (batchPlanning.get(params.id) === plan) batchPlanning.delete(params.id);
      }).catch(() => {});
      return plan;
    },

    setSelectedSourceId: (sourceId) => {
      const selectedSourceId = configuredDownloadSource(
        sourceId,
        get().customSources
      ).id;
      set({ selectedSourceId });
      saveSourcePreference(selectedSourceId);
    },

    setPreferredFormat: (format) => {
      if (!isArchiveFormat(format)) {
        return;
      }
      set({ preferredFormat: format });
      savePreferredFormat(format);
    },

    setPreferredBatchGrouping: (grouping) => {
      if (!isBatchGrouping(grouping)) {
        return;
      }
      set({ preferredBatchGrouping: grouping });
      savePreferredBatchGrouping(grouping);
    },

    setMaidataAliases: (enabled) => {
      set({ maidataAliases: enabled });
      saveBooleanPreference(MAIDATA_ALIASES_PREFERENCE_KEY, enabled);
    },

    setMaidataPreciseLevels: (enabled) => {
      set({ maidataPreciseLevels: enabled });
      saveBooleanPreference(MAIDATA_PRECISE_LEVELS_PREFERENCE_KEY, enabled);
    },

    addCustomSource: (name, url) => {
      const normalizedName = normalizeCustomDownloadSourceName(name);
      const baseUrl = normalizeCustomDownloadSourceUrl(url);
      if (normalizedName === null || baseUrl === null) {
        return null;
      }
      const id = createCustomSourceId();
      const source: CustomDownloadSourceConfig = {
        id,
        name: normalizedName,
        baseUrl,
      };
      set((state) => ({
        customSources: [...state.customSources, source],
        sourceProbes: {
          ...state.sourceProbes,
          [id]: { state: "testing", latencyMs: null, measuredAt: null },
        },
      }));
      saveCustomSources(get().customSources);
      const version = (customSourceProbeVersions.get(id) ?? 0) + 1;
      customSourceProbeVersions.set(id, version);
      void probeCustomDownloadSource(baseUrl).then((result) => {
        const current = get().customSources.find((entry) => entry.id === id);
        if (
          customSourceProbeVersions.get(id) !== version ||
          current?.baseUrl !== baseUrl
        ) {
          return;
        }
        set((state) => ({
          sourceProbes: {
            ...state.sourceProbes,
            [id]: { ...result, measuredAt: Date.now() },
          },
        }));
      });
      return id;
    },

    updateCustomSource: (id, name, url) => {
      if (!isCustomDownloadSourceId(id)) {
        return false;
      }
      const normalizedName = normalizeCustomDownloadSourceName(name);
      const baseUrl = normalizeCustomDownloadSourceUrl(url);
      const current = get().customSources.find((source) => source.id === id);
      if (!current || normalizedName === null || baseUrl === null) {
        return false;
      }
      const urlChanged = current.baseUrl !== baseUrl;
      set((state) => ({
        customSources: state.customSources.map((source) =>
          source.id === id
            ? { ...source, name: normalizedName, baseUrl }
            : source
        ),
        sourceProbes: urlChanged
          ? {
              ...state.sourceProbes,
              [id]: { state: "testing", latencyMs: null, measuredAt: null },
            }
          : state.sourceProbes,
      }));
      saveCustomSources(get().customSources);
      if (urlChanged) {
        const version = (customSourceProbeVersions.get(id) ?? 0) + 1;
        customSourceProbeVersions.set(id, version);
        void probeCustomDownloadSource(baseUrl).then((result) => {
          const latest = get().customSources.find((source) => source.id === id);
          if (
            customSourceProbeVersions.get(id) !== version ||
            latest?.baseUrl !== baseUrl
          ) {
            return;
          }
          set((state) => ({
            sourceProbes: {
              ...state.sourceProbes,
              [id]: { ...result, measuredAt: Date.now() },
            },
          }));
        });
      }
      return true;
    },

    removeCustomSource: (id) => {
      if (
        !isCustomDownloadSourceId(id) ||
        !get().customSources.some((source) => source.id === id)
      ) {
        return false;
      }
      customSourceProbeVersions.set(
        id,
        (customSourceProbeVersions.get(id) ?? 0) + 1
      );
      set((state) => {
        const sourceProbes = { ...state.sourceProbes };
        delete sourceProbes[id];
        return {
          customSources: state.customSources.filter(
            (source) => source.id !== id
          ),
          selectedSourceId:
            state.selectedSourceId === id
              ? DEFAULT_DOWNLOAD_SOURCE_ID
              : state.selectedSourceId,
          sourceProbes,
        };
      });
      saveCustomSources(get().customSources);
      if (get().selectedSourceId === DEFAULT_DOWNLOAD_SOURCE_ID) {
        saveSourcePreference(DEFAULT_DOWNLOAD_SOURCE_ID);
      }
      return true;
    },

    refreshSourceProbes: async (force = false) => {
      if (sourceProbePromise) {
        return sourceProbePromise;
      }
      const customSources = get().customSources;
      if (
        !force &&
        sourceProbesAreFresh(
          get().sourceProbes,
          customSources,
          Date.now()
        )
      ) {
        return;
      }

      set((state) => {
        const sourceProbes = { ...state.sourceProbes };
        for (const source of DOWNLOAD_SOURCES) {
          sourceProbes[source.id] = {
            ...(sourceProbes[source.id] ?? {
              latencyMs: null,
              measuredAt: null,
            }),
            state: "testing",
          };
        }
        for (const source of customSources) {
          sourceProbes[source.id] = {
            ...(sourceProbes[source.id] ?? {
              latencyMs: null,
              measuredAt: null,
            }),
            state: "testing",
          };
        }
        return { sourceProbes };
      });

      const run = (async () => {
        const [builtInResults, customResults] = await Promise.all([
          Promise.all(
            DOWNLOAD_SOURCES.map(async (source) => ({
              sourceId: source.id,
              result: await probeDownloadSource(source.id),
            }))
          ),
          Promise.all(
            customSources.map(async (source) => ({
              sourceId: source.id,
              baseUrl: source.baseUrl,
              result: await probeCustomDownloadSource(source.baseUrl),
            }))
          ),
        ]);
        const measuredAt = Date.now();
        set((state) => {
          const sourceProbes = createInitialDownloadSourceProbes(
            state.customSources
          );
          for (const { sourceId, result } of builtInResults) {
            sourceProbes[sourceId] = { ...result, measuredAt };
          }
          for (const source of state.customSources) {
            const measured = customResults.find(
              (result) =>
                result.sourceId === source.id &&
                result.baseUrl === source.baseUrl
            );
            sourceProbes[source.id] = measured
              ? { ...measured.result, measuredAt }
              : state.sourceProbes[source.id] ?? {
                  state: "idle",
                  latencyMs: null,
                  measuredAt: null,
                };
          }
          return { sourceProbes };
        });
      })();
      sourceProbePromise = run;
      try {
        await run;
      } finally {
        if (sourceProbePromise === run) {
          sourceProbePromise = null;
        }
      }
    },

    restartWithSource: (id, sourceId) => restartJobWithSource(id, sourceId, true),

    restartLegacyBatch: async (id) => {
      const job = get().jobs.find((entry) => entry.id === id);
      const spec = jobSpecs.get(id);
      if (!job?.mobileLegacyBatch || !spec || (job.status !== "paused" && job.status !== "error")) return [];
      const charts = batchChartsFromSpec(spec);
      if (!charts) return [];
      // Explicit replacement only. Remove synchronously to prevent a second
      // gesture scheduling a duplicate, and gate new fetches on old cleanup.
      mobileCleanupIds.add(id);
      get().dismiss(id);
      return get().startBatch({
        id: newBatchJobId(), title: spec.title, charts, includeVideo: true,
        format: spec.format as BatchArchiveFormat, sourceId: job.sourceId,
        sourceBaseUrl: job.sourceBaseUrl, sourceName: job.sourceName,
      });
    },

    resume: (id) => {
      const job = get().jobs.find((entry) => entry.id === id);
      if (
        !job ||
        restartingJobs.has(id) ||
        (job.status !== "paused" && job.status !== "error")
      ) {
        return;
      }
      const spec = jobSpecs.get(id);
      if (!spec) {
        return;
      }
      // Mark the transition immediately so a second resume/source switch cannot
      // queue behind the same paused run. startRun serializes against a file
      // checkpoint that may still be finishing from pause().
      const startedAt = Date.now();
      patchJob(id, {
        status: "packing",
        error: null,
        errorKind: null,
        errorDetail: null,
        speedBps: 0,
        etaMs: null,
        archiveCurrentFile: null,
        startedAt,
      });
      void startRun(id, startedAt, spec, false);
    },

    resumeInterrupted: () => {
      // Only failures a reconnect can plausibly fix. A permanent 404 and a
      // manual pause both stay put: retrying the first is pointless, and
      // overriding the second would be the app disobeying the user.
      const resumable = get().jobs.filter(
        (job) =>
          job.status === "error" &&
          (job.errorKind === "offline" ||
            job.errorKind === "network" ||
            job.errorKind === "server")
      );
      for (const job of resumable) {
        get().resume(job.id);
      }
      return resumable.length;
    },

    pause: (id) => {
      const job = get().jobs.find((entry) => entry.id === id);
      // Pausing a still-queued job takes it out of the queue without ever
      // opening a connection.
      if (!job || (job.status !== "packing" && job.status !== "queued")) {
        return;
      }
      // Abort current requests. Only whole files are durable; reset every
      // unfinished row so the paused UI matches what can actually be resumed.
      abortControllers.get(id)?.abort();
      abortControllers.delete(id);
      speedSamples.delete(id);
      patchJob(id, {
        ...completedCheckpointProgress(job),
        status: "paused",
        speedBps: 0,
      });
    },

    saveArchive: (id, index) => {
      const job = get().jobs.find((entry) => entry.id === id);
      const archive = job?.archives?.[index];
      const blob = preparedArchives.get(id)?.[index];
      if (!job || !archive || !blob) return false;
      let requested = false;
      try {
        const cleanup = saveBlobAsFile(blob, archive.fileName);
        const cleanups = archiveSaveCleanups.get(id) ?? new Set<() => void>();
        cleanups.add(cleanup);
        archiveSaveCleanups.set(id, cleanups);
        requested = true;
      } catch {
        // Saving is separate from fetching; switching mirrors cannot help.
      }
      const archives = job.archives!.map((entry, current) => current === index
        ? { ...entry, requested, error: !requested } : entry);
      patchJob(id, {
        archives,
        ...(job.status === "ready" || job.status === "success" ? {
          status: archives.every((entry) => entry.requested) ? "success" as const : "ready" as const,
        } : {}),
      });
      if (requested && !archive.requested && job.status === "ready" && archives.every((entry) => entry.requested)) {
        const spec = jobSpecs.get(id);
        if (spec) void recordLibraryHandoff(spec);
      }
      return requested;
    },

    confirmSavedBatch: (id) => {
      const job = get().jobs.find((entry) => entry.id === id);
      if (!job?.mobileBatch || job.status !== "success" || !job.archives?.length ||
        job.archives.some((archive) => !archive.requested || archive.error)) return false;
      for (const cleanup of archiveSaveCleanups.get(id) ?? []) cleanup();
      archiveSaveCleanups.delete(id);
      mobileCleanupIds.add(id);
      const release = releasePreparedArchives(id);
      fallbackInputs.delete(id);
      patchJob(id, {
        archives: undefined,
        savedArchiveInfo: {
          fileNames: job.archives.map((archive) => archive.fileName),
          archiveCount: job.archives.length, format: job.format,
        },
      });
      // Keep the lightweight success/count metadata so a multi-part selection
      // does not lose completed progress every time the user releases a part.
      void enqueueLifecycle(id, async () => {
        try {
          await release;
          await deleteJob(id);
        } finally {
          mobileCleanupIds.delete(id);
          pumpJobQueue();
        }
      });
      return true;
    },

    dismiss: (id) => {
      const job = get().jobs.find((entry) => entry.id === id);
      abandonSelection(jobSpecs.get(id));
      if (job?.mobileBatch && job.archives?.length) mobileCleanupIds.add(id);
      abortControllers.get(id)?.abort();
      abortControllers.delete(id);
      speedSamples.delete(id);
      jobSpecs.delete(id);
      fallbackInputs.delete(id);
      const release = releasePreparedArchives(id, job?.archives?.some((archive) => archive.requested));
      // Ordinary dismissal preserves the URL's timed browser handoff. Only an
      // explicit confirmation that files are on disk may revoke them early.
      archiveSaveCleanups.delete(id);
      jobTriedSources.delete(id);
      jobAutoSwitchCounts.delete(id);
      set((state) => ({ jobs: state.jobs.filter((job) => job.id !== id) }));
      pumpJobQueue();
      void enqueueLifecycle(id, async () => {
        // A checkpoint callback that began just before dismiss must finish
        // before cleanup, otherwise it could recreate an orphaned file record.
        try {
          await release;
          await deleteJob(id);
        } finally {
          mobileCleanupIds.delete(id);
          pumpJobQueue();
        }
      });
    },

    rerunHistoryEntry: async (key) => {
      const entry = get().history.find((candidate) => candidate.key === key);
      if (!entry) {
        return;
      }
      const source = configuredDownloadSource(
        get().selectedSourceId,
        get().customSources
      );
      // A brand-new id: the original job id may still be on screen (or have a
      // live spec), and reusing it would adopt that generation's checkpoints.
      const id =
        entry.job.kind === "batch"
          ? newBatchJobId()
          : `${entry.job.id}#again:${Date.now().toString(36)}`;
      if (entry.job.kind === "batch") {
        const charts = batchChartsFromSpec(entry.job);
        if (charts) {
          await get().startBatch({
            id, title: entry.job.title, charts, includeVideo: true,
            format: entry.job.format as BatchArchiveFormat,
            sourceId: source.id, individual: entry.job.individual,
          });
          return;
        }
      }
      beginJob({
        ...entry.job,
        batchSelectionId: undefined,
        id,
        createdAt: Date.now(),
        sourceId: source.id,
        sourceBaseUrl: source.baseUrl,
        ...(source.name ? { sourceName: source.name } : {}),
        files: routeDownloadFiles(entry.job.files, source.id, source.baseUrl),
      });
    },

    clearDownloadHistory: () => {
      set({ history: [] });
      void clearHistory();
    },

    hydrateFromStorage: () => {
      if (hydrated) {
        return;
      }
      hydrated = true;
      const customSources = loadCustomSources();
      set({
        customSources,
        preferredFormat: loadPreferredFormat(),
        preferredBatchGrouping: loadPreferredBatchGrouping(),
        maidataAliases: loadBooleanPreference(MAIDATA_ALIASES_PREFERENCE_KEY, false),
        maidataPreciseLevels: loadBooleanPreference(
          MAIDATA_PRECISE_LEVELS_PREFERENCE_KEY,
          true
        ),
        selectedSourceId: loadSourcePreference(customSources),
        sourceProbes: createInitialDownloadSourceProbes(customSources),
      });
      saveCustomSources(customSources);
      subscribeToCheckpointFailures((kind) => {
        set({ checkpointsUnavailable: true, ...(kind === "blocked" ? { checkpointsBlocked: true } : {}) });
      });
      // Best-effort: without it, checkpoints for a big batch are the first
      // thing a browser evicts under storage pressure, silently turning
      // "resume after a reload" into "start over".
      void requestPersistentStorage();
      void loadHistory().then((history) => {
        set((state) => ({ history: [...new Map([...history, ...state.history].map((entry) => [entry.key, entry])).values()]
          .sort((left, right) => right.finishedAt - left.finishedAt).slice(0, MAX_DOWNLOAD_HISTORY) }));
      });
      void (async () => {
        const [stored, selections] = await Promise.all([loadAllJobs(), loadBatchSelections()]);
        const storedIds = new Set(stored.map((job) => job.id));
        for (const selection of selections) {
          if (batchSelections.has(selection.id)) continue;
          // A crash/dismissal cannot turn a missing unfinished child into a
          // completed selection. Finished children may legitimately be absent.
          if (selection.jobIds.some((id) => !storedIds.has(id) && !selection.completedJobIds.includes(id))) {
            void enqueueSelectionWrite(selection.id, () => deleteBatchSelection(selection.id));
            continue;
          }
          batchSelections.set(selection.id, selection);
          if (selection.completedJobIds.length === selection.jobIds.length) void persistSelectionProgress(selection);
        }
        for (const storedSpec of stored) {
          if (get().jobs.some((job) => job.id === storedSpec.id)) {
            continue;
          }
          const inferredSourceId = inferDownloadSourceId(
            storedSpec.files,
            storedSpec.sourceId,
            storedSpec.sourceBaseUrl
          );
          const source = getSelectableDownloadSource(
            inferredSourceId,
            storedSpec.sourceBaseUrl,
            storedSpec.sourceName
          );
          const sourceId = source.id;
          // Normalize every configured/legacy mirror URL while hydrating. This
          // lets jobs saved before the Alice migration resume normally without
          // requiring the user to manually switch source first.
          const spec: PersistedJob = {
            ...storedSpec,
            sourceId,
            sourceBaseUrl: source.baseUrl,
            sourceName: source.name,
            files: routeDownloadFiles(
              storedSpec.files,
              sourceId,
              source.baseUrl
            ),
          };
          jobSpecs.set(spec.id, spec);
          const files = await loadFilesForJob(spec.id);
          // A same-id job may have started while IndexedDB was being read. Its
          // live state/spec wins over the older persisted snapshot.
          if (
            get().jobs.some((job) => job.id === spec.id) ||
            jobSpecs.get(spec.id) !== spec
          ) {
            continue;
          }
          const byName = new Map(files.map((file) => [file.name, file]));
          let completed = 0;
          let receivedBytes = 0;
          let totalBytes = 0;
          let totalKnown = true;
          for (const file of spec.files) {
            const prior = reusablePersistedFile(
              file,
              byName.get(file.name),
              spec.sourceBaseUrl
            );
            const received = prior?.blob.size ?? 0;
            receivedBytes += received;
            if (!prior) {
              totalKnown = false;
            } else {
              totalBytes += prior.size;
              completed += 1;
            }
          }
          const fileProgress =
            spec.kind === "single"
              ? spec.files.map((file) => {
                  const prior = reusablePersistedFile(
                    file,
                    byName.get(file.name),
                    spec.sourceBaseUrl
                  );
                  const received = prior?.blob.size ?? 0;
                  const total = prior?.size ?? null;
                  const status: AdxFileProgress["status"] = prior ? "done" : "pending";
                  return {
                    name: file.name,
                    received,
                    total,
                    status,
                  };
                })
              : [];

          upsertJob({
            id: spec.id,
            kind: spec.kind,
            directFile: directFileName(spec),
            ...mobileJobMetadata(spec),
            title: spec.title,
            sourceId,
            sourceBaseUrl: source.baseUrl,
            sourceName: source.name,
            format: spec.format as ArchiveFormat,
            status: spec.selection && spec.saveRequested ? "success" : "paused",
            completed,
            total: spec.files.length,
            receivedBytes,
            totalBytes: totalKnown ? totalBytes : 0,
            totalBytesEstimated: false,
            speedBps: 0,
            etaMs: null,
            fileProgress,
            archiveCurrentFile: null,
            error: null,
            errorKind: null,
            errorDetail: null,
            skippedFiles: [],
            autoSwitchedTo: null,
            startedAt: Date.now(),
          });
        }
      })();
    },

    presentInline: (id) => {
      set((state) => ({
        presented: { ...state.presented, [id]: (state.presented[id] ?? 0) + 1 },
      }));
    },

    unpresentInline: (id) => {
      set((state) => {
        const next = (state.presented[id] ?? 0) - 1;
        const presented = { ...state.presented };
        if (next > 0) {
          presented[id] = next;
        } else {
          delete presented[id];
        }
        return { presented };
      });
    },

    presentBottomBar: () => {
      set((state) => ({ bottomBars: state.bottomBars + 1 }));
    },

    unpresentBottomBar: () => {
      set((state) => ({ bottomBars: Math.max(0, state.bottomBars - 1) }));
    },
  };
});

/** Regroups the flat `${index}/name` download results back into per-chart folders. */
function batchChartsFromSpec(spec: PersistedJob): ChartDownloadSpec[] | null {
  const grouped = new Map<number, ChartDownloadSpec>();
  for (const file of spec.files) {
    const match = /^(\d+)\/(.+)$/.exec(file.name);
    if (!match) return null;
    const index = Number(match[1]);
    const dir = spec.dirByIndex?.[index];
    if (!dir) return null;
    const groupDir = spec.groupByIndex?.[index];
    const chart = grouped.get(index) ?? { dir, groupDir, genreDir: groupDir, files: [] };
    chart.files.push({ ...file, name: match[2]! });
    grouped.set(index, chart);
  }
  return [...grouped].sort(([a], [b]) => a - b).map(([, chart]) => chart);
}

/** Regroups the flat `${index}/name` download results back into per-chart folders. */
function regroupBatch(
  archiveInputs: AdxArchiveInput[],
  dirByIndex: string[],
  groupByIndex: string[]
): { name: string; groupDir?: string; files: AdxArchiveInput[] }[] {
  const grouped = new Map<number, AdxArchiveInput[]>();
  for (const input of archiveInputs) {
    const slash = input.name.indexOf("/");
    const index = Number(input.name.slice(0, slash));
    const baseName = input.name.slice(slash + 1);
    const bucket = grouped.get(index) ?? [];
    bucket.push({ name: baseName, blob: input.blob });
    grouped.set(index, bucket);
  }
  return [...grouped.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, files]) => ({
      name: dirByIndex[index],
      groupDir: groupByIndex[index] || undefined,
      files,
    }));
}

/**
 * Splits a regrouped batch into the archives to save: one per grouping folder
 * (version or genre, whichever layout the job was started with) when the
 * selection spans multiple folders — each named by that folder, e.g.
 * "25 CiRCLE" or "東方Project" — otherwise use the collection title.
 * Large ZIP/ADX groups split further into numbered independent archives,
 * keeping whole charts together. TAR.GZ retains one archive per group.
 */
export function splitBatchArchives(
  charts: NestedChart[],
  collectionTitle: string,
  format: ArchiveFormat = "adx",
  stream = false
): { name: string; charts: NestedChart[] }[] {
  if (charts.length === 0) {
    throw new Error("No charts selected");
  }
  const grouped = new Map<string, NestedChart[]>();
  for (const chart of charts) {
    const key = chart.groupDir ?? "";
    const bucket = grouped.get(key) ?? [];
    bucket.push(chart);
    grouped.set(key, bucket);
  }
  return [...grouped.entries()].flatMap(([groupDir, groupedCharts]) => {
    const name = grouped.size === 1 ? collectionTitle : groupDir || collectionTitle;
    const parts = stream || format === "tar.gz" ? [groupedCharts] : splitNestedZipCharts(groupedCharts);
    return parts.map((part, index) => ({
      name: parts.length === 1 ? name : `${name} (${index + 1})`,
      charts: part,
    }));
  });
}

/** Stable job id for a single-chart download, keyed by its archive base name. */
export function singleJobId(fileName: string): string {
  return `single:${fileName}`;
}

let batchJobSeq = 0;

/**
 * Unique id for each batch download start. Batch ids are deliberately NOT
 * derived from the collection name: every batch surface shares the same
 * default name, so a name-keyed id made a bar on one page adopt (and hide from
 * the tray) a job started on another page. Each bar instance keeps the id it
 * started; orphaned jobs render in the floating tray instead.
 */
export function newBatchJobId(): string {
  batchJobSeq += 1;
  return `batch:${Date.now().toString(36)}:${batchJobSeq}`;
}

import { Button } from "@/client/components/ui/button";
import { ChevronDownIcon, DownloadIcon, PauseIcon, PlayIcon } from "@/client/components/ui/icons";
import { Accordion } from "@cloudflare/kumo/primitives/accordion";
import { ProgressBar } from "@/client/components/ui/progress";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import type { ChartArchiveFormat } from "../downloads/chart-export";
import { DownloadImportGuideLink } from "./download-actions";
import { DownloadFormat } from "./download-format";
import { canSaveDownloadItem, downloadJobView, formatDownloadBytes } from "../downloads/presentation";
import { useDownloads } from "../downloads/provider";
import { DownloadFailure } from "../downloads/transfer";
import { recordChartActivity } from "../lib/chart-activity";
import { publicChartDownloadUrl } from "../queries/public-charts";

export function ChartDownloadAction({ publicId, versionId, size, title, directDownload = true }: { publicId: string; versionId: string; size: number; title: string; directDownload?: boolean }) {
  const downloads = useDownloads();
  const snapshot = downloads?.snapshot;
  const scope = snapshot?.scope;
  const latestRequest = useRef(0);
  const [format, setFormat] = useState<ChartArchiveFormat>("adx");
  const [request, setRequest] = useState<{ scope: string; status: "starting" | "saving" | "saved" | "error"; message?: string }>();
  const current = request?.scope === scope ? request : undefined;
  const job = snapshot?.jobs.find(candidate => candidate.items.length === 1 &&
    candidate.items[0]?.publicId === publicId && candidate.items[0].versionId === versionId);
  const item = job?.items[0];
  const view = job ? downloadJobView(job) : undefined;
  const pending = current?.status === "starting" || current?.status === "saving";
  const needsLatest = item?.status === "changed" || item?.status === "unavailable";
  const hasLocks = typeof navigator !== "undefined" && Boolean(navigator.locks);
  const legacyLink = directDownload && !item?.files;
  const canBuildAdx = Boolean((snapshot?.persistent || hasLocks || !legacyLink) &&
    (!job || item?.status === "ready" || job.warning !== "budget"));
  const archiveFormat = canBuildAdx ? format : "zip";
  const canSave = !!(job && item && snapshot && !needsLatest &&
    (archiveFormat === "adx" ? item.status === "ready" : canSaveDownloadItem(item, job, snapshot.persistent, hasLocks)));
  const canChooseFormat = Boolean(scope && canBuildAdx && (!job || item?.status === "ready"));
  const canDownloadOriginal = Boolean(scope && legacyLink && (!job || view?.needsAttention));
  const formatLabel = archiveFormat === "adx" ? m.ui_download_format_adx() : m.ui_download_format_zip();
  // The original ZIP size is accurate for legacy transfers. A CAS transfer size comes from the plan's files.
  const payloadBytes = view?.total ?? (legacyLink ? size : 0);

  async function run(action: "starting" | "saving") {
    if (!downloads || !scope || pending || (action === "saving" && !job)) return;
    const attempt = ++latestRequest.current;
    setRequest({ scope, status: action });
    try {
      if (action === "starting") {
        const added = await downloads.store.enqueue([publicId], "files", { expectedVersion: versionId });
        if (attempt !== latestRequest.current) return;
        setRequest(added ? undefined : { scope, status: "error", message: m.download_duplicate() });
      } else if (job) {
        await downloads.store.saveItem(job.id, publicId, { preserveQueue: true, format: archiveFormat, title });
        if (attempt === latestRequest.current) setRequest({ scope, status: "saved" });
      }
    } catch (error) {
      if (attempt !== latestRequest.current) return;
      const code = error instanceof DownloadFailure ? error.code : undefined;
      const message = code === "changed" ? m.ui_download_refresh_chart() : code === "unavailable" ? m.download_unavailable()
        : code === "busy" ? m.ui_download_wait_for_transfer() : m.download_failed();
      setRequest({ scope, status: "error", message });
    }
  }

  const status = current?.status === "starting" ? m.ui_download_starting() :
    current?.status === "saving" ? m.ui_download_saving() :
    current?.status === "saved" && !job ? m.download_save_requested() :
    item?.status === "changed" ? m.ui_download_refresh_chart() :
    item?.status === "unavailable" ? m.download_unavailable() :
    view?.allReady ? (snapshot?.busy ? m.ui_download_wait_for_transfer() : m.download_ready()) :
    view?.stage === "queued" ? m.download_queued() :
    view?.stage === "fetching" ? m.ui_download_transferring({
      received: formatDownloadBytes(view.received), total: formatDownloadBytes(view.total),
    }) : view?.stage === "paused" ? m.download_paused() : view?.needsAttention ? m.download_failed() : "";

  let action = {
    label: m.ui_download_chart(),
    Icon: DownloadIcon,
    disabled: !scope || Boolean(job) || pending,
    activate: (): void => { void run("starting"); },
  };
  if (scope && downloads && job) {
    if (view?.active) {
      action = { label: m.download_pause(), Icon: PauseIcon, disabled: false, activate: () => downloads.store.pause(job.id) };
    } else if (canSave) {
      action = {
        label: archiveFormat === "adx" ? m.ui_download_save_adx() : legacyLink ? m.download_save_original() : m.ui_download_save_zip(),
        Icon: DownloadIcon,
        disabled: pending || Boolean(snapshot?.busy),
        activate: () => void run("saving"),
      };
    } else if (view?.canResume && !needsLatest) {
      action = { label: m.download_resume(), Icon: PlayIcon, disabled: false, activate: () => downloads.store.resume(job.id) };
    }
  }
  const { Icon } = action;
  const showQueue = Boolean(job || current?.status === "error");
  const originalDownload = () => { void recordChartActivity("downloads", [publicId]); };

  return <div className="community-chart-download-action grid min-w-0 basis-full gap-2">
    <div className="community-chart-download-main">
      {!scope && legacyLink ? (
        <Button asChild size="lg" className="community-chart-download-primary">
          <a href={publicChartDownloadUrl(publicId)} onClick={originalDownload} download>
            <DownloadIcon aria-hidden="true" />{m.public_chart_download()}
          </a>
        </Button>
      ) : (
        <Button type="button" size="lg" className="community-chart-download-primary"
          disabled={action.disabled} onClick={action.activate}>
          <Icon aria-hidden="true" />{action.label}
        </Button>
      )}
      {payloadBytes > 0 && view?.stage !== "fetching" ? (
        <span className="text-base tabular-nums text-muted-foreground">{formatDownloadBytes(payloadBytes)}</span>
      ) : null}
    </div>
    {view?.active ? <ProgressBar aria-label={m.download_progress()} max={view.total || 1} value={view.received} /> : null}
    <div className={status || showQueue ? "flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base" : "sr-only"}>
      <span role="status" className="text-muted-foreground empty:sr-only">{status}</span>
      {showQueue ? <Link className="underline underline-offset-2" to={localizeHref("/downloads")}>{m.download_view_queue()}</Link> : null}
    </div>
    {current?.status === "error" ? <p role="alert" className="text-base">{current.message}</p> : null}
    <div className="community-chart-download-tools">
      {canChooseFormat || canDownloadOriginal ? (
        <Accordion.Root className="community-kumo-accordion community-chart-download-options min-w-0">
          <Accordion.Item value="format">
            <Accordion.Header>
              <Accordion.Trigger aria-label={`${m.ui_download_format()} · ${formatLabel}`} className="community-kumo-accordion-trigger flex min-h-11 w-full items-center justify-between gap-3 text-start text-base">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span>{m.ui_download_format()}</span><span className="text-base text-muted-foreground">{formatLabel}</span>
                </span>
                <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
              </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Panel className="community-kumo-accordion-panel">
              <div className="flex flex-wrap items-center gap-2 pb-2">
                {canChooseFormat ? <DownloadFormat value={archiveFormat} disabled={pending} onChange={setFormat} hideLabel /> : null}
                {canDownloadOriginal ? <Button asChild variant="ghost" className="min-h-11">
                  <a href={publicChartDownloadUrl(publicId)} onClick={originalDownload} download>{m.public_chart_download()}</a>
                </Button> : null}
              </div>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion.Root>
      ) : null}
      <DownloadImportGuideLink />
    </div>
  </div>;
}

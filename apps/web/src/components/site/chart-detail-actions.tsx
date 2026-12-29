"use client";

import * as React from "react";
import {
  CheckIcon,
  FilmIcon,
  MessageCircleIcon,
  PlayCircleIcon,
  RouteIcon,
  SearchIcon,
  Share2Icon,
} from "lucide-react";

import Link from "next/link";
import dynamic from "next/dynamic";
import type { SourceStep } from "@/lib/chart-source";
import { sourceCopy } from "@/lib/chart-source-copy";
import { useRouter } from "next/navigation";
import { buildPreviewHref, legacyPreviewHref } from "@/lib/chart-preview-route";
export { getChartPreviewAssets } from "@/lib/chart-preview-route";
import { ChartComments } from "@/components/site/chart-comments";
import { ChartMediaPlayer } from "@/components/site/chart-media-player";
import { Button } from "@astrodx/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@astrodx/ui/components/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@astrodx/ui/components/tooltip";
import { formatEntryTitle, type CatalogEntry } from "@/lib/catalog-shared";
import { getDictionary, type Locale } from "@/lib/i18n";
import { entrySlug } from "@/lib/route-slug";
import { cn } from "@astrodx/ui/lib/utils";

const ChartSourceFlow = dynamic(() => import("./chart-source-flow"), {
  ssr: false,
  loading: () => <div aria-busy="true" className="h-28 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />,
});

type DetailPanel = "media" | "comments" | "source" | null;

type ChartDetailActionsProps = {
  source?: SourceStep[];
  entry: CatalogEntry;
  locale: Locale;
};

export function ChartDetailActions({ entry, locale, source }: ChartDetailActionsProps) {
  const [activePanel, setActivePanel] = React.useState<DetailPanel>(null);

  const dictionary = getDictionary(locale);
  const detail = dictionary.detail;
  const closeLabel = detail.closePanel;
  const title = formatEntryTitle(entry, locale);
  const mediaLabel = entry.assets.has_pv ? detail.pvLabel : detail.audioLabel;
  const router = useRouter();
  const hasMedia =
    (entry.assets.has_pv && Boolean(entry.media.pv_url)) ||
    (entry.assets.has_audio && Boolean(entry.media.audio_url));
  const hasChartPreview = Boolean(entry.files.maidata);

  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (hasChartPreview && url.searchParams.get("preview") === "1") {
      router.replace(legacyPreviewHref(url, entry, locale));
    }
  }, [entry, hasChartPreview, locale, router]);

  const [shareCopied, setShareCopied] = React.useState(false);
  const shareResetTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (shareResetTimer.current) {
        clearTimeout(shareResetTimer.current);
      }
    };
  }, []);

  const handleShare = React.useCallback(async () => {
    if (typeof window === "undefined") {
      return;
    }
    const url = window.location.href;
    // Prefer the native share sheet where available (mostly mobile).
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        // The user dismissing the sheet is a normal outcome, not a failure.
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        // Any other failure falls through to the clipboard path below.
      }
    }
    try {
      await navigator.clipboard?.writeText(url);
      setShareCopied(true);
      if (shareResetTimer.current) {
        clearTimeout(shareResetTimer.current);
      }
      shareResetTimer.current = setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // Clipboard access denied — nothing more we can do silently.
    }
  }, [title]);

  // Sheet manages Escape, scroll locking and focus. Only one
  // panel is mounted at a time, so `activePanel` alone decides which.
  const closePanel = React.useCallback(() => setActivePanel(null), []);

  const copy = sourceCopy[locale];
  const overlay =
    activePanel === "source" && source ? (
      <DetailPanel title={copy.title} closeLabel={closeLabel} variant="centered" onClose={closePanel}>
        <div className="p-4 md:p-6">
          <p className="mb-4 text-base font-semibold [overflow-wrap:anywhere]">{title}</p>
          <ChartSourceFlow steps={source} locale={locale} />
        </div>
      </DetailPanel>
    ) : activePanel === "media" ? (
      <DetailPanel
        title={mediaLabel}
        closeLabel={closeLabel}
        variant="centered"
        onClose={closePanel}
      >
        <div className="p-4">
          <ChartMediaPlayer entry={entry} locale={locale} />
        </div>
      </DetailPanel>
    ) : activePanel === "comments" ? (
      <DetailPanel
        title={detail.comments}
        closeLabel={closeLabel}
        variant="centered"
        className="max-w-3xl"
        onClose={closePanel}
      >
        <div className="p-4">
          <ChartComments
            pageKey={`/charts/${entrySlug(entry)}`}
            pageTitle={title}
            locale={locale}
          />
        </div>
      </DetailPanel>
    ) : null;

  return (
    <>
      <TooltipProvider>
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={detail.actionsLabel}>
            {/* Visible labels keep preview and gameplay search discoverable on touch screens. */}
            {hasChartPreview ? (
              <Button variant="outline" size="touch" nativeButton={false} role="link" render={<Link href={buildPreviewHref(entry, locale)} />}>
                <PlayCircleIcon data-icon="inline-start" aria-hidden="true" />
                {detail.chartPreview}
              </Button>
            ) : null}
            <Button
              variant="ghost" size="touch"
              nativeButton={false}
              role="link"
              render={<a href={`https://search.bilibili.com/video?keyword=${encodeURIComponent(`${entry.title} maimai 手元`)}`} target="_blank" rel="noopener noreferrer" title={detail.chartConfirmHint} />}
            >
              <SearchIcon data-icon="inline-start" aria-hidden="true" />
              {detail.chartConfirm}
            </Button>
            {source ? (
              <Button type="button" variant="ghost" size="touch" aria-haspopup="dialog" onClick={() => setActivePanel("source")}>
                <RouteIcon data-icon="inline-start" aria-hidden="true" />
                {copy.title}
              </Button>
            ) : null}
            {hasMedia ? (
              <ActionIconButton
                label={mediaLabel}
                onClick={() => setActivePanel("media")}
              >
                <FilmIcon aria-hidden="true" />
              </ActionIconButton>
            ) : null}
            <ActionIconButton label={detail.comments} onClick={() => setActivePanel("comments")}>
              <MessageCircleIcon aria-hidden="true" />
            </ActionIconButton>
            <ActionIconButton
              label={shareCopied ? detail.shareCopied : detail.share}
              onClick={handleShare}
            >
              {shareCopied ? (
                <CheckIcon aria-hidden="true" />
              ) : (
                <Share2Icon aria-hidden="true" />
              )}
            </ActionIconButton>
          </div>
          {hasChartPreview ? (
            <p className="max-w-xs text-xs text-muted-foreground">
              {detail.chartPreviewDescription}
            </p>
          ) : null}
        </div>
      </TooltipProvider>
      {overlay}
    </>
  );
}

/** Secondary actions keep their labels visible with a full touch target. */
function ActionIconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="touch"
            aria-label={label}
            onClick={onClick}
          />
        }
      >
        {children}
        <span aria-hidden="true">
          {label}
        </span>
      </TooltipTrigger>
      <TooltipContent sideOffset={6}>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A crawlable link directly to the requested preview difficulty. */
export function PreviewDifficultyTrigger({ href, label, className, children }: {
  href: string; label: string; className?: string; children: React.ReactNode;
}) {
  return <Link href={href} title={label} aria-label={label} className={cn("rounded-md transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", className)}>{children}</Link>;
}

/** Sheet provides the portal, focus handling and modal semantics for the detail panels. */
function DetailPanel({
  title,
  closeLabel,
  variant,
  className,
  children,
  onClose,
}: {
  title: string;
  closeLabel: string;
  variant: "centered" | "fullscreen";
  className?: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <SheetContent
        variant={variant}
        closeLabel={closeLabel}
        aria-describedby={undefined}
        className={cn("overflow-hidden", className)}
      >
        <SheetHeader className="flex h-12 shrink-0 flex-row items-center gap-3 space-y-0 border-b border-border/70 pl-4 pr-12">
          <SheetTitle className="min-w-0 flex-1 truncate text-sm font-medium">
            {title}
          </SheetTitle>
        </SheetHeader>
        {/* `flex-auto`, not `flex-1`. The centered variant sizes itself with
            `h-fit`, and a `flex: 1 1 0%` child has no basis to contribute to a
            fit-content parent — WebKit resolves that to zero, which collapsed
            the audio and comment panels on iOS to just their title bar. With
            `flex: 1 1 auto` the body's own content is the basis, so the panel
            grows to fit, and `min-h-0` still lets it shrink and scroll once the
            container hits its max height. The fullscreen variant has a definite
            height, so it is unaffected either way. */}
        <div className="min-h-0 flex-auto overflow-y-auto">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

"use client";

import { useState } from "react";
import { ArrowUpRightIcon, DownloadIcon, FolderOpenIcon, PackageIcon } from "lucide-react";
import { Button } from "@astrodx/ui/components/button";
import { requiresManualArchiveSave, saveBlobAsFile } from "@/lib/adx-archive-shared";
import { playerCopy } from "@/lib/chart-export/player-copy";
import { getDictionary, type Locale } from "@/lib/i18n";
import type { PreparedLevel } from "@/lib/sonolus/level";
import { formatBytes } from "./downloads/format-bytes";

type Output = { blob: Blob; filename: string };

export type LocalFiles = { template: File[]; media: File[] };
export type LocalSelection = { files: LocalFiles; setFiles: (value: LocalFiles) => void };

export function SonolusDownload({ prepared, credit, locale, files, setFiles, collection }: LocalSelection & {
  prepared: PreparedLevel;
  collection: boolean;
  credit: string;
  locale: Locale;
}) {
  const { catalogBrowser, preview } = getDictionary(locale);
  const copy = playerCopy[locale];
  const [state, setState] = useState<Output | "loading" | "badMedia" | "badTemplate" | null>(null);
  const busy = state === "loading";
  const ready = typeof state === "object" && state;
  function picker(field: keyof LocalFiles, accept: string) {
    const names = files[field].map(file => file.name).join(" · ");
    return (
      <label className="grid min-w-0 gap-1.5 text-sm font-medium">
        {copy[field]}
        <span className="relative flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-dashed border-border bg-background px-3 py-2 text-primary hover:border-primary has-focus-visible:outline-2 has-focus-visible:outline-ring">
          <FolderOpenIcon className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">{names || copy.choose}</span>
          <input
            type="file" className="absolute inset-0 size-full cursor-pointer opacity-0"
            data-template={field === "template" ? "" : undefined}
            data-media={field === "media" ? "" : undefined}
            title={names || copy.choose} accept={accept} multiple={field === "media"}
            required={!files[field].length} disabled={busy}
            onChange={event => {
              setFiles({ ...files, [field]: Array.from(event.target.files ?? []) });
              setState(null);
            }} />
        </span>
      </label>
    );
  }
  async function create(form: HTMLFormElement) {
    if (ready) {
      saveBlobAsFile(ready.blob, ready.filename);
      return;
    }
    const source = files.template[0];
    if (!source || !files.media.length || busy) return;
    setState("loading");
    try {
      const { buildCollection } = await import("@/lib/sonolus/package");
      const output = await buildCollection(prepared, source, files.media, credit);
      if (!form.isConnected) {
        setState(null);
        return;
      }
      setState(output);
      if (!requiresManualArchiveSave() || navigator.userActivation?.isActive) saveBlobAsFile(output.blob, output.filename);
    } catch (error) {
      setState(error instanceof Error && error.message === "Invalid local media" ? "badMedia" : "badTemplate");
    }
  }
  return (
    <div data-chart-export="sonolus" className="grid min-w-0 gap-3">
      {!collection ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button type="button" size="touch" data-chart-file="level"
            className="h-auto min-h-11 max-w-full grow gap-2 px-3 py-2 whitespace-normal"
            onClick={() => saveBlobAsFile(prepared.data, `${prepared.name}.level.gz`)}>
            <DownloadIcon aria-hidden="true" data-icon="inline-start" />
            {catalogBrowser.download} <span className="font-mono text-xs">.level.gz</span>
          </Button>
          <span className="text-xs text-muted-foreground">{formatBytes(prepared.data.size)}</span>
        </div>
      ) : (
        <form className="grid min-w-0 gap-3" onSubmit={event => {
          event.preventDefault();
          void create(event.currentTarget);
        }}>
          {picker("template", ".scp")}
          {picker("media", ".adx,.zip,.mp3,.ogg,.wav,.png,.jpg,.jpeg")}
          <p className="text-sm leading-relaxed text-muted-foreground">
            {copy.local}{" "}
            <a href="https://wiki.sonolus.com/getting-started/explore/collections"
              className="whitespace-nowrap text-primary underline underline-offset-4" target="_blank" rel="noreferrer">
              Sonolus Wiki<ArrowUpRightIcon aria-hidden="true" className="inline size-3.5" />
            </a>
          </p>
          <Button type="submit" size="touch" data-chart-file="scp" disabled={busy}
            className="h-auto min-h-11 w-full gap-2 px-3 py-2 whitespace-normal">
            <PackageIcon aria-hidden="true" data-icon="inline-start" />
            {busy ? preview.loading : ready ? `${catalogBrowser.download} .scp · ${formatBytes(ready.blob.size)}` : copy.make}
          </Button>
          {(state === "badTemplate" || state === "badMedia") && (
            <p className="text-sm text-destructive" role="alert">{copy[state]}</p>
          )}
        </form>
      )}
      <p className="text-sm leading-relaxed text-muted-foreground">{copy.precision}</p>
    </div>
  );
}

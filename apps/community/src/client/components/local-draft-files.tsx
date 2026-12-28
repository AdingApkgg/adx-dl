import { Accordion } from "@cloudflare/kumo/primitives/accordion";
import { type DragEvent, useId, useRef, useState } from "react";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { ChevronDownIcon, FileIcon, FolderInputIcon } from "@/client/components/ui/icons";
import { m } from "@/paraglide/messages.js";
import { CHART_AUDIO_ACCEPT } from "@/shared/chart-audio";
import { formatDownloadBytes } from "../downloads/presentation";
import type { ImportSelection } from "../imports/model";
import { type ChartParts, droppedChartParts, packChartFolder, packChartParts } from "../lib/chart-input";

const archiveTypes = ".adx,.zip,application/zip";
const directoryAttributes = { webkitdirectory: "", directory: "" };

export function packDraftFile(selection: ImportSelection, signal?: AbortSignal): Promise<File> {
  if ("file" in selection) return Promise.resolve(selection.file);
  return "folder" in selection ? packChartFolder(selection.folder, signal) : packChartParts(selection.parts, signal);
}

function takeFiles(input: HTMLInputElement) {
  const files = Array.from(input.files ?? []);
  input.value = "";
  return files;
}

export function FilePickerButton({ id, label, accept, directory = false, primary = false, describedBy, onFiles }: {
  id: string;
  label: string;
  accept?: string;
  directory?: boolean;
  primary?: boolean;
  describedBy?: string;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <label htmlFor={id} className="sr-only">{label}</label>
    <input
      ref={input}
      id={id}
      type="file"
      accept={accept}
      multiple={directory}
      hidden
      {...(directory ? directoryAttributes : {})}
      onChange={event => {
        const files = takeFiles(event.currentTarget);
        if (files.length) onFiles(files);
      }}
    />
    <Button
      id={`${id}-trigger`}
      type="button"
      variant={primary ? "default" : "outline"}
      size={primary ? "lg" : "default"}
      className="min-h-11 max-w-full whitespace-normal text-start"
      aria-describedby={describedBy}
      onClick={() => input.current?.click()}
    >
      {primary ? <FileIcon aria-hidden="true" /> : directory ? <FolderInputIcon aria-hidden="true" /> : null}
      {label}
    </Button>
  </>;
}

function fileDrag(transfer: DataTransfer) {
  return Array.from(transfer.types ?? []).includes("Files") || Boolean(transfer.files?.length);
}

function ArchivePicker({ id, disabled, describedBy, onPick, onParts }: {
  id: string;
  disabled: boolean;
  describedBy?: string;
  onPick: (file: File) => void;
  onParts: (parts: ChartParts) => void;
}) {
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [invalidDrop, setInvalidDrop] = useState(false);
  const hintId = `${id}-hint`;

  const pick = (file: File) => {
    if (disabled) return;
    setInvalidDrop(false);
    onPick(file);
  };

  function drop(event: DragEvent<HTMLDivElement>) {
    if (!fileDrag(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (disabled) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 1 && /\.(?:adx|zip)$/i.test(files[0].name)) return pick(files[0]);
    const parts = droppedChartParts(files);
    setInvalidDrop(!parts);
    if (parts) onParts(parts);
  }

  return (
    <div
      className="grid min-w-0 justify-items-start gap-2 rounded-lg border border-dashed border-border bg-background p-4 data-[dragging=true]:border-primary data-[dragging=true]:bg-accent sm:p-5"
      role="group"
      aria-label={m.chart_choose_zip()}
      data-slot="draft-archive-picker"
      data-dragging={dragging && !disabled}
      onDragEnter={event => {
        if (!fileDrag(event.dataTransfer)) return;
        event.preventDefault();
        dragDepth.current += 1;
        if (!disabled) setDragging(true);
      }}
      onDragOver={event => {
        if (!fileDrag(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? "none" : "copy";
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDrop={drop}
    >
      <FilePickerButton
        id={id}
        label={m.chart_choose_zip()}
        accept={archiveTypes}
        primary
        describedBy={describedBy ? `${hintId} ${describedBy}` : hintId}
        onFiles={([file]) => { if (file) pick(file); }}
      />
      <p id={hintId} className="text-base text-muted-foreground">
        {m.ui_author_archive_limit()}{" "}
        <span className="[@media(pointer:coarse)]:hidden">{m.ui_author_archive_drop_hint()}</span>
      </p>
      {invalidDrop ? <Alert variant="destructive">{m.ui_author_archive_drop_invalid()}</Alert> : null}
    </div>
  );
}

function SelectedFileRow({ file, onRemove, slot }: { file: File; onRemove?: () => void; slot?: string }) {
  return (
    <div data-slot={slot} className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border p-2.5">
      <div className="flex min-w-0 flex-1 basis-36 items-start gap-2">
        <FileIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 text-base [overflow-wrap:anywhere]">
          <span className="block">{file.name}</span>
          <span className="block text-base tabular-nums text-muted-foreground">{formatDownloadBytes(file.size)}</span>
        </p>
      </div>
      {onRemove ? (
        <Button type="button" variant="ghost" size="sm" className="min-h-11" aria-label={`${m.chart_part_remove()} ${file.name}`} onClick={onRemove}>
          {m.chart_part_remove()}
        </Button>
      ) : null}
    </div>
  );
}

function DraftParts({ id, multiple, onSelect }: { id: string; multiple: boolean; onSelect: (selections: ImportSelection[]) => void }) {
  const [parts, setParts] = useState<ChartParts>({});
  return (
    <fieldset className={multiple ? "min-w-0 space-y-3 rounded-lg border p-3" : "min-w-0 space-y-3"}>
      <legend className={multiple ? "px-1 text-base font-medium" : "text-base font-medium"}>{m.chart_parts_title()}</legend>
      <p className="text-base text-muted-foreground">{m.chart_parts_hint()}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          ["maidata", m.chart_part_maidata(), ".txt"],
          ["audio", m.chart_part_audio(), CHART_AUDIO_ACCEPT],
          ["cover", m.chart_part_cover(), ".jpg,.jpeg,.png,.webp"],
          ["video", m.chart_part_video(), ".mp4,.webm"],
        ] as const).map(([role, label, accept]) => {
          const file = parts[role];
          const choose = ([next]: File[]) => { if (next) setParts(current => ({ ...current, [role]: next })); };
          const remove = () => {
            setParts(current => { const next = { ...current }; delete next[role]; return next; });
            if (!multiple) document.getElementById(`${id}-${role}-trigger`)?.focus();
          };
          return <div key={role} className={multiple ? "min-w-0" : "grid min-w-0 justify-items-start gap-1"}>
            {multiple ? <>
              <label htmlFor={`${id}-${role}`} className="block text-base">{label}</label>
              <input id={`${id}-${role}`} type="file" accept={accept} className="max-w-full"
                onChange={event => choose(takeFiles(event.currentTarget))} />
            </> : <FilePickerButton id={`${id}-${role}`} label={label} accept={accept} onFiles={choose} />}
            {file && (multiple ? (
              <div className="mt-1 flex items-start gap-2">
                <p className="min-w-0 flex-1 break-all text-base text-muted-foreground">{file.name}</p>
                <Button type="button" variant="outline" aria-label={`${m.chart_part_remove()} ${label}`} onClick={remove}>
                  {m.chart_part_remove()}
                </Button>
              </div>
            ) : <SelectedFileRow file={file} onRemove={remove} />)}
          </div>;
        })}
      </div>
      <Button type="button" variant="outline" disabled={!parts.maidata} onClick={() => onSelect([{ parts }])}>
        {m.author_add_parts()}
      </Button>
    </fieldset>
  );
}

export function LocalDraftFiles({ disabled, multiple = false, onSelect, selectedFile, onRemoveFile, describedBy }: {
  disabled: boolean;
  multiple?: boolean;
  onSelect: (selections: ImportSelection[]) => void;
  selectedFile?: File | null;
  onRemoveFile?: () => void;
  describedBy?: string;
}) {
  const id = useId();
  const zipId = `${id}-zip`;
  const folderId = `${id}-folder`;
  const chooseFolder = (files: File[]) => { if (files.length) onSelect([{ folder: files }]); };
  const removeArchive = onRemoveFile ? () => {
    onRemoveFile();
    document.getElementById(`${zipId}-trigger`)?.focus();
  } : undefined;

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      {multiple ? <>
        <div className="community-upload-options">
          <div>
            <label htmlFor={zipId} className="block text-base">{m.author_add_archives()}</label>
            <input id={zipId} type="file" accept={archiveTypes} multiple onChange={event => {
              const files = takeFiles(event.currentTarget);
              if (files.length) onSelect(files.map(file => ({ file })));
            }} />
          </div>
          <div>
            <label htmlFor={folderId} className="block text-base">{m.chart_choose_folder()}</label>
            <input id={folderId} type="file" {...directoryAttributes} multiple
              onChange={event => chooseFolder(takeFiles(event.currentTarget))} />
          </div>
        </div>
        <DraftParts id={id} multiple onSelect={onSelect} />
      </> : <>
        <ArchivePicker id={zipId} disabled={disabled} describedBy={describedBy} onPick={file => onSelect([{ file }])}
          onParts={parts => onSelect([{ parts }])} />
        {selectedFile ? <SelectedFileRow file={selectedFile} onRemove={removeArchive} slot="draft-selected-file" /> : null}
        <Accordion.Root className="community-kumo-accordion">
          <Accordion.Item value="other-sources">
            <Accordion.Header>
              <Accordion.Trigger className="community-kumo-accordion-trigger flex min-h-11 w-full items-center justify-between gap-3 text-start text-base">
                {m.ui_author_archive_other_sources()}<ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
              </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Panel className="community-kumo-accordion-panel">
              <div className="min-w-0 space-y-4 p-1">
                <FilePickerButton id={folderId} label={m.chart_choose_folder()} directory onFiles={chooseFolder} />
                <DraftParts id={id} multiple={false} onSelect={onSelect} />
              </div>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion.Root>
      </>}
    </fieldset>
  );
}

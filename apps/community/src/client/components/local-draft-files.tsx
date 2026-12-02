import { Button } from "@/client/components/ui/button";
import { useId, useState } from "react";
import { m } from "@/paraglide/messages.js";
import type { ImportSelection } from "../imports/model";
import { type ChartParts, packChartFolder, packChartParts } from "../lib/chart-input";

export function packDraftFile(selection: ImportSelection, signal?: AbortSignal): Promise<File> {
  if ("file" in selection) return Promise.resolve(selection.file);
  return "folder" in selection ? packChartFolder(selection.folder, signal) : packChartParts(selection.parts, signal);
}

export function LocalDraftFiles({ disabled, multiple = false, onSelect }: {
  disabled: boolean;
  multiple?: boolean;
  onSelect: (selections: ImportSelection[]) => void;
}) {
  const id = useId();
  const [parts, setParts] = useState<ChartParts>({});
  return <fieldset disabled={disabled} className="min-w-0 space-y-4">
    <div className="community-upload-options">
      <div><label htmlFor={`${id}-zip`} className="block text-sm">{multiple ? m.author_add_archives() : m.chart_choose_zip()}</label>
        <input id={`${id}-zip`} type="file" accept=".adx,.zip,application/zip" multiple={multiple} onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onSelect(files.map(file => ({ file })));
        }} /></div>
      <div><label htmlFor={`${id}-folder`} className="block text-sm">{m.chart_choose_folder()}</label>
        <input id={`${id}-folder`} type="file" {...{ webkitdirectory: "", directory: "" }} multiple onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onSelect([{ folder: files }]);
        }} /></div>
    </div>
    <fieldset className="min-w-0 space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">{m.chart_parts_title()}</legend>
      <p className="text-sm text-muted-foreground">{m.chart_parts_hint()}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          ["maidata", m.chart_part_maidata(), ".txt"],
          ["audio", m.chart_part_audio(), ".mp3,.ogg,.wav"],
          ["cover", m.chart_part_cover(), ".jpg,.jpeg,.png,.webp"],
          ["video", m.chart_part_video(), ".mp4,.webm"],
        ] as const).map(([role, label, accept]) => <div key={role} className="min-w-0">
          <label htmlFor={`${id}-${role}`} className="block text-sm">{label}</label>
          <input id={`${id}-${role}`} type="file" accept={accept} className="max-w-full" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) setParts(current => ({ ...current, [role]: file }));
          }} />
          {parts[role] ? <div className="mt-1 flex items-start gap-2">
            <p className="min-w-0 flex-1 break-all text-sm text-muted-foreground">{parts[role].name}</p>
            <Button type="button" variant="outline" aria-label={`${m.chart_part_remove()} ${label}`} onClick={() => {
              setParts(current => { const next = { ...current }; delete next[role]; return next; });
            }}>{m.chart_part_remove()}</Button>
          </div> : null}
        </div>)}
      </div>
      <Button type="button" variant="outline" disabled={!parts.maidata} onClick={() => onSelect([{ parts }])}>{m.author_add_parts()}</Button>
    </fieldset>
  </fieldset>;
}

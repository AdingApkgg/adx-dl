import { useId } from "react";
import { Select } from "@/client/components/ui/form-controls";
import { m } from "@/paraglide/messages.js";
import type { ChartArchiveFormat } from "../downloads/chart-export";

export function DownloadFormat({ value, disabled, onChange, hideLabel }: {
  value: ChartArchiveFormat;
  disabled?: boolean;
  onChange: (value: ChartArchiveFormat) => void;
  hideLabel?: boolean;
}) {
  const id = useId();
  return <label htmlFor={id} className="inline-flex flex-wrap items-center gap-2 text-base">
    <span className={hideLabel ? "sr-only" : undefined}>{m.ui_download_format()}</span>
    <Select
      id={id}
      className="min-h-11"
      value={value}
      disabled={disabled}
      onChange={event => onChange(event.currentTarget.value === "adx" ? "adx" : "zip")}
    >
      <option value="adx">{m.ui_download_format_adx()}</option>
      <option value="zip">{m.ui_download_format_zip()}</option>
    </Select>
  </label>;
}

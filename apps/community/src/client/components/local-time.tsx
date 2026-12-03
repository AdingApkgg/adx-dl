import type { ReactNode } from "react";
import { m } from "@/paraglide/messages.js";
import { formatViewerDateTime, useViewerTimeZone, viewerDay } from "../lib/local-time";

export function LocalTime({ value, dateOnly, label, className }: {
  value: string | null | undefined;
  dateOnly?: boolean;
  label?: (date: string) => ReactNode;
  className?: string;
}) {
  const timeZone = useViewerTimeZone();
  const date = dateOnly ? viewerDay(value, timeZone) ?? "—" : formatViewerDateTime(value, timeZone) ?? m.dash_unknown();
  return <time dateTime={value ?? undefined} className={className}>{label ? label(date) : date}</time>;
}

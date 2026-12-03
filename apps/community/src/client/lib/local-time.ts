import { useSyncExternalStore } from "react";
import { m } from "@/paraglide/messages.js";

type TimeValue = string | number | Date | null | undefined;

const utc = "UTC";
const calendarDay = /^\d{4}-\d{2}-\d{2}$/u;
const localInput = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;

const subscribers = new Set<() => void>();
let currentZone: string | undefined;

const readDeviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || utc;
const getDeviceZone = () => currentZone ??= readDeviceZone();
const getServerZone = () => utc;

function refreshZone() {
  const zone = readDeviceZone();
  if (zone === currentZone) return;
  currentZone = zone;
  for (const callback of subscribers) callback();
}

function subscribe(callback: () => void) {
  if (subscribers.size === 0) {
    window.addEventListener("focus", refreshZone);
    document.addEventListener("visibilitychange", refreshZone);
    currentZone = readDeviceZone();
  }
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
    if (subscribers.size > 0) return;
    window.removeEventListener("focus", refreshZone);
    document.removeEventListener("visibilitychange", refreshZone);
    currentZone = undefined;
  };
}

/** The browser adopts its device time after hydrating the server's UTC markup. */
export function useViewerTimeZone(): string {
  return useSyncExternalStore(subscribe, getDeviceZone, getServerZone);
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallTime(value: TimeValue, timeZone: string) {
  if (value == null || (typeof value === "string" && !/(?:Z|[+-]\d{2}:?\d{2})$/iu.test(value))) return null;
  const timestamp = typeof value === "string" ? Date.parse(value) : typeof value === "number" ? value : value.getTime();
  if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8.64e15) return null;
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      calendar: "gregory", numberingSystem: "latn", timeZone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
      second: "2-digit", timeZoneName: "short",
    });
    formatters.set(timeZone, formatter);
  }
  const fields = Object.fromEntries(formatter.formatToParts(timestamp).map(part => [part.type, part.value]));
  return {
    day: `${fields.year?.padStart(4, "0")}-${fields.month}-${fields.day}`,
    minute: `${fields.hour}:${fields.minute}`,
    second: fields.second,
    zone: fields.timeZoneName,
  };
}

export function viewerDay(value: TimeValue, timeZone: string): string | null {
  if (typeof value === "string" && calendarDay.test(value)) return value;
  return wallTime(value, timeZone)?.day ?? null;
}

export function formatViewerDateTime(value: TimeValue, timeZone: string): string | null {
  if (typeof value === "string" && calendarDay.test(value)) return value;
  const wall = wallTime(value, timeZone);
  return wall ? `${wall.day} ${wall.minute}:${wall.second} ${wall.zone}` : null;
}

export function useViewerDateFormatter(): (value: TimeValue) => string {
  const timeZone = useViewerTimeZone();
  return value => formatViewerDateTime(value, timeZone) ?? m.dash_unknown();
}

export function formatViewerDateTimeInput(value: TimeValue, timeZone: string): string {
  const wall = wallTime(value, timeZone);
  return wall ? `${wall.day}T${wall.minute}` : "";
}

/** Resolve wall-clock input without losing either occurrence when the clock moves back. */
export function viewerDateTimeInputCandidates(value: string, timeZone: string): string[] {
  if (!localInput.test(value)) return [];
  const wallTimestamp = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wallTimestamp)) return [];
  const day = 86_400_000;
  const candidates = new Set<number>();
  for (const probe of [wallTimestamp - day, wallTimestamp + day]) {
    const local = wallTime(probe, timeZone);
    if (!local) continue;
    const localTimestamp = Date.parse(`${local.day}T${local.minute}:${local.second}Z`);
    const candidate = wallTimestamp + probe - localTimestamp;
    if (formatViewerDateTimeInput(candidate, timeZone) === value) candidates.add(candidate);
  }
  return [...candidates].sort((left, right) => left - right).map(time => new Date(time).toISOString());
}

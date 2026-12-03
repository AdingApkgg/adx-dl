import { act } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { LocalTime } from "@/client/components/local-time";
import { formatViewerDateTime, formatViewerDateTimeInput, parseViewerDateTimeInput, viewerDay } from "@/client/lib/local-time";

test("local dates follow midnight and the actual DST offset of each instant", () => {
  const zone = "America/Los_Angeles";
  expect(viewerDay("2026-01-01T00:30:00Z", zone)).toBe("2025-12-31");
  expect(viewerDay("2026-01-01", zone)).toBe("2026-01-01");
  expect(formatViewerDateTime("2026-01-01", zone)).toBe("2026-01-01");
  expect(formatViewerDateTime("2026-03-08T09:59:00Z", zone)).toMatch(/^2026-03-08 01:59:00 /u);
  expect(formatViewerDateTime("2026-03-08T10:00:00Z", zone)).toMatch(/^2026-03-08 03:00:00 /u);
  expect(formatViewerDateTimeInput("2026-01-01T00:30:00Z", "Asia/Tokyo")).toBe("2026-01-01T09:30");
  expect(parseViewerDateTimeInput("2026-01-07T13:30")).toBe(new Date("2026-01-07T13:30").toISOString());
  expect(parseViewerDateTimeInput("2026-02-30T13:30")).toBeNull();
});

test("server UTC markup hydrates and switches to the viewer's timezone without a mismatch", async () => {
  const options = Intl.DateTimeFormat().resolvedOptions();
  const zone = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
  zone.mockReturnValue({ ...options, timeZone: "America/Los_Angeles" });
  const instant = "2026-01-01T00:30:00Z";
  const container = document.createElement("div");
  const element = <><LocalTime value={instant} /><LocalTime value={instant} dateOnly /></>;
  container.innerHTML = renderToString(element);
  document.body.append(container);
  const times = container.querySelectorAll("time");
  const onRecoverableError = vi.fn();
  let root: Root | undefined;
  try {
    expect(times[0]?.textContent).toBe("2026-01-01 00:30:00 UTC");
    expect(times[1]?.textContent).toBe("2026-01-01");
    await act(async () => { root = hydrateRoot(container, element, { onRecoverableError }); });
    expect(times[0]?.textContent).toBe("2025-12-31 16:30:00 PST");
    expect(times[1]?.textContent).toBe("2025-12-31");
    expect(times[0]?.getAttribute("datetime")).toBe(instant);
    expect(onRecoverableError).not.toHaveBeenCalled();

    zone.mockReturnValue({ ...options, timeZone: "Asia/Tokyo" });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(times[0]?.textContent).toBe("2026-01-01 09:30:00 GMT+9");
  } finally {
    await act(async () => { root?.unmount(); });
    container.remove();
  }
});

import { getBrowserApi, getBrowserQueryClient } from "./browser";
import { chartStatsKey } from "../queries/community-stats";

/** Track site actions without storing account identifiers or browser fingerprints. */
export async function recordChartActivity(metric: "views" | "downloads", publicIds: string[]) {
  if (typeof window === "undefined" || !publicIds.length) return false;
  try {
    const response = await getBrowserApi().api.v1.stats.activity.$post(
      { json: { metric, publicIds } }, { init: { keepalive: true, cache: "no-store" } },
    );
    if (!response.ok) return false;
    for (const id of publicIds) void getBrowserQueryClient().invalidateQueries({ queryKey: chartStatsKey(id) });
    return true;
  } catch {
    // Downloads and navigation must still work when statistics cannot be recorded.
    return false;
  }
}

const viewWindow = 30 * 60 * 1000;
const pendingViews = new Set<string>();
export async function recordChartView(publicId: string) {
  if (pendingViews.has(publicId)) return;
  const key = "adxc-chart-view:" + publicId, now = Date.now();
  try {
    if (now - Number(sessionStorage.getItem(key)) < viewWindow) return;
  } catch { /* Storage can be disabled. */ }
  pendingViews.add(publicId);
  try {
    if (await recordChartActivity("views", [publicId])) sessionStorage.setItem(key, String(now));
  } catch { /* The session cache is optional. */ }
  finally { pendingViews.delete(publicId); }
}

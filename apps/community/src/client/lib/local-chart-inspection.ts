import { ApiError } from "@/shared/api-client";
import type { LocalChartInspection, LocalChartInspectionResult } from "../workers/local-chart-inspection";

export type { LocalChartPreview } from "../workers/local-chart-inspection";

export function inspectLocalChart(file: File, signal?: AbortSignal, { preview = false }: { preview?: boolean } = {}): Promise<LocalChartInspection> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    const worker = new Worker(new URL("../workers/local-chart-inspection.ts", import.meta.url), { type: "module" });
    let done = false;
    function finish(outcome: LocalChartInspectionResult) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      worker.terminate();
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) reject(signal.reason);
      else if ("error" in outcome) reject(new ApiError(422, outcome.error, "Could not inspect the chart package"));
      else resolve(outcome.metadata);
    }
    const invalid = { error: "CHART_PACKAGE_INVALID" };
    const abort = () => finish(invalid);
    const timeout = setTimeout(abort, preview ? 45_000 : 15_000);
    signal?.addEventListener("abort", abort, { once: true });
    worker.onerror = abort;
    worker.onmessageerror = abort;
    worker.onmessage = (event: MessageEvent<LocalChartInspectionResult>) => finish(event.data);
    try { worker.postMessage({ file, preview }); }
    catch { finish(invalid); }
  });
}

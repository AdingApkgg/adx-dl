import { ApiError } from "@/shared/api-client";
import type { LocalChartInspection, LocalChartInspectionRequest, LocalChartInspectionResult, PreparedLocalChartFiles } from "../workers/local-chart-inspection";

export type { LocalChartPreview, PreparedLocalChartFile, PreparedLocalChartFiles } from "../workers/local-chart-inspection";

type Success = Exclude<LocalChartInspectionResult, { error: string }>;

function invalidPackage(code = "CHART_PACKAGE_INVALID") {
  return new ApiError(422, code, "Could not inspect the chart package");
}

function inspect(request: LocalChartInspectionRequest, signal?: AbortSignal): Promise<Success> {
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
      else if ("error" in outcome) reject(invalidPackage(outcome.error));
      else resolve(outcome);
    }
    const invalid = { error: "CHART_PACKAGE_INVALID" };
    const abort = () => finish(invalid);
    const timeout = setTimeout(abort, request.mode === "publication" ? 120_000 : request.mode === "preview" ? 45_000 : 15_000);
    signal?.addEventListener("abort", abort, { once: true });
    worker.onerror = abort;
    worker.onmessageerror = abort;
    worker.onmessage = (event: MessageEvent<LocalChartInspectionResult>) => finish(event.data);
    try { worker.postMessage(request); }
    catch { finish(invalid); }
  });
}

export async function inspectLocalChart(file: File, signal?: AbortSignal, { preview = false }: { preview?: boolean } = {}): Promise<LocalChartInspection> {
  const result = await inspect({ file, mode: preview ? "preview" : "metadata" }, signal);
  if ("metadata" in result) return result.metadata;
  throw invalidPackage();
}

export async function prepareLocalChartFiles(file: File, signal?: AbortSignal): Promise<PreparedLocalChartFiles> {
  const result = await inspect({ file, mode: "publication" }, signal);
  if ("publication" in result) return result.publication;
  throw invalidPackage();
}

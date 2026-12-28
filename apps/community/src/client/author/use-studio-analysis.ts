import { useEffect, useState } from "react";
import type { StudioAnalysis } from "./studio-analysis";

/** One snapshot per worker. Terminating an outdated parse also interrupts a pathological input. */
export function useStudioAnalysis(source: string, immediate: boolean, documentId: number) {
  const [latest, setResult] = useState<{ source: string; documentId: number; analysis?: StudioAnalysis }>();
  // Keep the last playable revision while typing, never across an import.
  // The new audio file must not inherit the previous song's tempo or offset.
  const result = latest?.documentId === documentId ? latest : undefined;
  useEffect(() => {
    let worker: Worker | undefined;
    let timeout: ReturnType<typeof setTimeout>;
    function finish(analysis?: StudioAnalysis) {
      clearTimeout(timeout);
      worker?.terminate();
      setResult({ source, documentId, analysis });
    }
    const start = setTimeout(() => {
      try {
        worker = new Worker(new URL("./studio-worker.ts", import.meta.url), { type: "module" });
        timeout = setTimeout(() => finish(), 5000);
        worker.onerror = () => finish();
        worker.onmessageerror = () => finish();
        worker.onmessage = (event: MessageEvent<StudioAnalysis>) => finish(event.data);
        worker.postMessage(source);
      } catch { finish(); }
    }, immediate ? 0 : 160);
    return () => { clearTimeout(start); clearTimeout(timeout); worker?.terminate(); };
  }, [source, immediate, documentId]);
  return { pending: result?.source !== source, analysis: result?.analysis, analyzedSource: result?.source };
}

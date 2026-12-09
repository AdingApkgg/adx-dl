import { Button } from "@/client/components/ui/button";
import { useEffect, useState } from "react";

import { m } from "@/paraglide/messages.js";
import { inspectLocalChart, type LocalChartPreview } from "../lib/local-chart-inspection";
import { PrivateChartPreview } from "./private-chart-preview";

type PreviewState = LocalChartPreview | "unavailable" | "failed";

export const localDraftPreviewId = "local-draft-preview";

export function LocalDraftPreview({ draftId, file }: { draftId: string; file: File }) {
  const [preview, setPreview] = useState<PreviewState>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const job = new AbortController();
    void inspectLocalChart(file, job.signal, { preview: true }).then(
      result => { if (!job.signal.aborted) setPreview(result.preview ?? "unavailable"); },
      () => { if (!job.signal.aborted) setPreview("failed"); },
    );
    return () => job.abort();
  }, [file, attempt]);

  if (preview && typeof preview === "object") {
    return <PrivateChartPreview
      id={draftId}
      versionId="local-preview"
      summary={preview.summary}
      localAssets={preview.files}
      sectionId={localDraftPreviewId}
    />;
  }

  return <section id={localDraftPreviewId} className="community-draft-panel scroll-mt-24" aria-labelledby="local-draft-preview-title">
    <h2 id="local-draft-preview-title" className="community-section-title">{m.ui_author_draft_preview_title()}</h2>
    <p className="text-base text-muted-foreground" role="status">
      {preview === "failed" ? m.ui_author_draft_preview_failed()
        : preview === "unavailable" ? m.ui_author_draft_preview_unavailable()
          : m.ui_author_draft_preview_loading()}
    </p>
    {preview === "failed" ? <div><Button type="button" variant="outline" onClick={() => {
      setPreview(undefined);
      setAttempt(value => value + 1);
    }}>{m.author_retry()}</Button></div> : null}
  </section>;
}

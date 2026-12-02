import { queryOptions } from "@tanstack/react-query";
import { ApiError, okJson } from "@/shared/api-client";
import { draftPublishInput, type LocalChartDraft } from "../author/local-draft";
import { getLocalDraft, listLocalDrafts } from "../author/local-drafts-db";

export const localDraftsKey = (ownerId: string) => ["local-chart-drafts", ownerId] as const;
export const localDraftsQuery = (ownerId: string) => queryOptions({
  queryKey: [...localDraftsKey(ownerId), "list"] as const,
  queryFn: () => listLocalDrafts(ownerId),
  retry: false,
  gcTime: 0,
});
export const localDraftQuery = (ownerId: string, id: string) => queryOptions({
  queryKey: [...localDraftsKey(ownerId), "draft", id] as const,
  queryFn: async () => await getLocalDraft(ownerId, id) ?? null,
  retry: false,
  gcTime: 0,
});

export async function publishLocalDraft(ownerId: string, draft: LocalChartDraft, signal: AbortSignal) {
  if (!draft.file) throw Error("CHART_PACKAGE_INVALID");
  const body = new FormData();
  body.append("archive", draft.file, draft.file.name);
  body.append("input", JSON.stringify(draftPublishInput(draft)));
  const result = await okJson(await fetch("/api/v1/me/charts/publish", {
    method: "POST", headers: { "X-AstroDX-Actor": ownerId }, body, signal, redirect: "error",
  })) as { id?: unknown; publicId?: unknown; revision?: unknown } | null;
  if (typeof result?.id !== "string" || typeof result.publicId !== "string" || typeof result.revision !== "number") {
    throw new ApiError(502, "CHART_PUBLISH_RESPONSE_INVALID", "Unexpected publication response");
  }
  return { id: result.id, publicId: result.publicId, revision: result.revision };
}

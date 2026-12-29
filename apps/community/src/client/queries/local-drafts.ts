import { hexToBytes } from "@noble/hashes/utils.js";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, okJson } from "@/shared/api-client";
import { draftPublishInput, type LocalChartDraft } from "../author/local-draft";
import { getLocalDraft, listLocalDrafts } from "../author/local-drafts-db";
import { prepareLocalChartFiles } from "../lib/local-chart-inspection";
import { publicationWaiter, readPublicationWait } from "./publication-wait";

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

const publishedChart = z.object({ id: z.string().min(1), publicId: z.string().min(1), revision: z.int().positive() });
const signedUpload = z.strictObject({
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  url: z.url().max(8192),
  headers: z.strictObject({
    "content-type": z.literal("application/octet-stream"),
    "content-disposition": z.literal("attachment"),
    "cache-control": z.literal("no-store"),
    "x-amz-checksum-sha256": z.string(),
  }),
});
const publishPlan = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("published"), result: publishedChart }),
  z.strictObject({ mode: z.literal("direct"), sessionId: z.uuid(), uploads: z.array(signedUpload).max(128) }),
]);

export type LocalDraftPublishProgress = { phase: "unpacking" | "planning" | "verifying" | "waiting" }
  | { phase: "uploading"; completed: number; total: number };
type Upload = z.infer<typeof signedUpload> & { body: Blob };

function invalidPublication() {
  return new ApiError(502, "CHART_PUBLISH_RESPONSE_INVALID", "Unexpected publication response");
}

function approveUpload(upload: z.infer<typeof signedUpload>, sessionId: string, files: Map<string, Blob>): Upload {
  const body = files.get(upload.sha256);
  if (!body?.size) throw invalidPublication();
  // Remove after checking so repeated entries are rejected before any PUT is sent.
  files.delete(upload.sha256);
  const url = new URL(upload.url);
  const b2 = url.protocol === "https:" && !url.port && /^s3\.[a-z0-9-]+\.backblazeb2\.com$/u.test(url.hostname);
  const loopback = typeof window !== "undefined" && url.origin === window.location.origin &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && ["http:", "https:"].includes(url.protocol);
  const checksum = btoa(String.fromCharCode(...hexToBytes(upload.sha256)));
  if ((!b2 && !loopback) || url.username || url.password || url.hash || !url.search ||
    url.pathname !== `/adxc-files/chart-staging/${sessionId}/${upload.sha256}` ||
    upload.headers["x-amz-checksum-sha256"] !== checksum) throw invalidPublication();
  return { ...upload, body };
}

async function uploadMissingFiles(uploads: Upload[], signal: AbortSignal, onProgress?: (progress: LocalDraftPublishProgress) => void) {
  if (!uploads.length) return;
  const stop = new AbortController();
  const transfer = AbortSignal.any([signal, stop.signal]);
  let next = 0, completed = 0;
  const total = uploads.length;
  onProgress?.({ phase: "uploading", completed, total });
  async function send() {
    while (next < total) {
      transfer.throwIfAborted();
      const { body, headers, url } = uploads[next++]!;
      const response = await fetch(url, {
        method: "PUT", body, headers, signal: transfer, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      });
      void response.body?.cancel().catch(() => {});
      if (!response.ok) throw new Error("B2 upload request failed");
      transfer.throwIfAborted();
      onProgress?.({ phase: "uploading", completed: ++completed, total });
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(4, total) }, () => send()));
  } catch {
    stop.abort();
    signal.throwIfAborted();
    throw new ApiError(503, "CHART_DIRECT_UPLOAD_FAILED", "Could not upload chart files");
  }
}

export async function publishLocalDraft(
  ownerId: string, draft: LocalChartDraft, signal: AbortSignal, onProgress?: (progress: LocalDraftPublishProgress) => void,
) {
  if (!draft.file) throw Error("CHART_PACKAGE_INVALID");
  const input = draftPublishInput(draft);
  onProgress?.({ phase: "unpacking" });
  const { archiveSha256, files } = await prepareLocalChartFiles(draft.file, signal);
  async function post(action: "prepare" | "complete", payload: object) {
    const body = JSON.stringify(payload);
    const wait = publicationWaiter(signal);
    onProgress?.({ phase: action === "prepare" ? "planning" : "verifying" });
    for (;;) {
      signal.throwIfAborted();
      const response = await fetch(`/api/v1/me/charts/publish/${action}`, {
        method: "POST", credentials: "same-origin", headers: { "X-AstroDX-Actor": ownerId, "Content-Type": "application/json" },
        body, signal, redirect: "error",
      });
      let seconds = 3;
      if (response.status === 202) {
        seconds = (await readPublicationWait(response)).seconds;
      } else {
        try { return await okJson(response); }
        catch (error) {
          // Also recognize the previous server's explicit maintenance response.
          if (!(error instanceof ApiError && error.status === 503 && error.code === "STORAGE_MAINTENANCE")) throw error;
        }
      }
      onProgress?.({ phase: "waiting" });
      await wait(seconds);
    }
  }
  const planned = publishPlan.safeParse(await post("prepare", {
    input, archiveSha256, files: files.map(({ path, sha256, body }) => ({ path, sha256, size: body.size })),
  }));
  if (!planned.success) throw invalidPublication();
  if (planned.data.mode === "published") return planned.data.result;
  const { sessionId, uploads } = planned.data;
  const bodies = new Map(files.map(({ sha256, body }) => [sha256, body]));
  await uploadMissingFiles(uploads.map(upload => approveUpload(upload, sessionId, bodies)), signal, onProgress);
  const result = publishedChart.safeParse(await post("complete", { sessionId }));
  if (!result.success) throw invalidPublication();
  return result.data;
}

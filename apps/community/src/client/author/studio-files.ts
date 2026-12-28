import { ApiError } from "@/shared/api-client";
import { chartAudioMime } from "@/shared/chart-audio";
import { packChartParts, validateChartPart } from "../lib/chart-input";
import { prepareLocalChartFiles } from "../lib/local-chart-inspection";

export type StudioMedia = { audio: File | null; cover: File | null; video: File | null };

export function validateStudioMedia(role: keyof StudioMedia, file: File): void {
  validateChartPart(role, file);
}

export async function readStudioSource(file: File, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  validateChartPart("maidata", file);
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  try {
    // Keep source offsets aligned with the textarea's LF-based selectionStart.
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n");
  } catch {
    throw new ApiError(422, "CHART_INVALID_UTF8", "Expected a UTF-8 chart");
  }
}

function mediaType(name: string): [keyof StudioMedia, string] | undefined {
  const audio = chartAudioMime(name);
  if (audio) return ["audio", audio];
  if (/\.jpe?g$/i.test(name)) return ["cover", "image/jpeg"];
  const image = /\.(png|webp)$/i.exec(name);
  if (image) return ["cover", `image/${image[1].toLowerCase()}`];
  const video = /\.(mp4|webm)$/i.exec(name);
  if (video) return ["video", `video/${video[1].toLowerCase()}`];
}

/** Reuse the bounded worker extraction, including path checks, CRCs and per-entry limits.
 * A preview can omit heavy assets. An editable copy must account for every file. */
export async function readStudioArchive(file: File, signal: AbortSignal) {
  const { files } = await prepareLocalChartFiles(file, signal);
  const media: StudioMedia = { audio: null, cover: null, video: null };
  let score: File | undefined;
  for (const { path, body } of files) {
    const name = path.split("/").at(-1)!;
    if (!score && /\.txt$/i.test(name)) {
      score = new File([body], name);
      continue;
    }
    const type = mediaType(name);
    if (!type || media[type[0]]) {
      throw new ApiError(422, "STUDIO_EXTRA_FILES", "The editor cannot preserve all files in this package");
    }
    const [role, mime] = type;
    const asset = new File([body], name, { type: mime });
    validateStudioMedia(role, asset);
    media[role] = asset;
  }
  if (!score) throw new ApiError(422, "CHART_MAIDATA_MISSING", "Missing score file");
  return { source: await readStudioSource(score, signal), media };
}

export async function packStudioArchive(source: string, media: StudioMedia, signal: AbortSignal): Promise<File> {
  signal.throwIfAborted();
  return packChartParts({
    maidata: new File([source], "maidata.txt", { type: "text/plain;charset=utf-8" }),
    audio: media.audio ?? undefined,
    cover: media.cover ?? undefined,
    video: media.video ?? undefined,
  }, signal);
}

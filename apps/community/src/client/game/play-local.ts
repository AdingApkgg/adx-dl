import { ParseLimitError, parseSimaiChart } from "@lxns-network/maimai-chart-engine/parser";
import { CHART_AUDIO_ACCEPT, CHART_AUDIO_NAME, CHART_TRACK_NAME, hasFlacStreamInfo } from "@/shared/chart-audio";
import type { ChartDifficulty } from "@/shared/charts";
import { normalizeChartMaidata } from "@/shared/charts-maidata";
import { preparePlayChart } from "./play-run";
import type { PlayIdentity } from "./wm-player";

const MiB = 1024 * 1024;
export const PLAY_LOCAL_LIMITS = {
  entries: 128, total: 64 * MiB, maidata: MiB, audio: 32 * MiB, cover: 8 * MiB, video: 64 * MiB,
} as const;
const MAX_DEPTH = 8;
const MAX_PATH_BYTES = 240;
const MAX_NOTES = 100_000;
const MAX_DURATION_MS = 3_600_000;
const SLOTS = [1, 2, 3, 4, 5, 6, 7] as const;

export type PlayLocalFiles = { maidata: File; audio: File; cover?: File; video?: File };
export type PlayLocalSelection = { identity: PlayIdentity; files: PlayLocalFiles };
type LocalEntry = { file: File; path: string };
type LocalDifficulty = { difficulty: ChartDifficulty; level: string };
type LocalChart = { title: string; difficulties: LocalDifficulty[]; skipped: number; files: PlayLocalFiles };
type ErrorCode = "missing_maidata" | "missing_audio" | "ambiguous" | "invalid" | "limits" | "no_difficulties" | "folder_unavailable";

export class PlayLocalError extends Error {
  constructor(readonly code: ErrorCode) { super(code); this.name = "PlayLocalError"; }
}
function fail(code: ErrorCode): never { throw new PlayLocalError(code); }

// The browser DOM typings do not expose the async iterator on directory handles everywhere.
type NativeFile = { kind: "file"; name: string; getFile(): Promise<File> };
export type PlayLocalDirectory = { kind: "directory"; name: string; values(): AsyncIterable<PlayLocalDirectory | NativeFile> };

const ASSETS = {
  maidata: { standard: /^maidata\.txt$/i, extension: /\.txt$/i },
  audio: { standard: CHART_TRACK_NAME, extension: CHART_AUDIO_NAME },
  cover: { standard: /^bg\.(jpe?g|png|webp)$/i, extension: /\.(jpe?g|png|webp)$/i },
  video: { standard: /^pv\.(mp4|webm)$/i, extension: /\.(mp4|webm)$/i },
} as const;
export const PLAY_LOCAL_ACCEPT = `.txt,${CHART_AUDIO_ACCEPT},.jpg,.jpeg,.png,.webp,.mp4,.webm`;
const ROLES = ["maidata", "audio", "cover", "video"] as const;

function safePath(raw: string) {
  if (raw.length > MAX_PATH_BYTES) fail("limits");
  const parts = raw.normalize("NFC").split("/");
  // File paths are for grouping only, never for fetching or writing.
  if (parts.some(part => !part || part === "." || part === ".." || /[\\:\p{Cc}]/u.test(part))) fail("invalid");
  if (parts.length > MAX_DEPTH || new TextEncoder().encode(parts.join("/")).length > MAX_PATH_BYTES) fail("limits");
  return parts;
}

function countBytes(total: number, file: File) {
  if (!Number.isSafeInteger(file.size) || file.size < 0) fail("invalid");
  if (file.size > PLAY_LOCAL_LIMITS.total - total) fail("limits");
  return total + file.size;
}

/** Only called after an explicit picker gesture, with no extra permission requests. */
export async function readPlayLocalFolder(root: PlayLocalDirectory, signal?: AbortSignal): Promise<LocalEntry[]> {
  let entries = 0;
  let bytes = 0;
  const files: LocalEntry[] = [];
  async function walk(directory: PlayLocalDirectory, path: string) {
    signal?.throwIfAborted();
    for await (const handle of directory.values()) {
      signal?.throwIfAborted();
      if (++entries > PLAY_LOCAL_LIMITS.entries) fail("limits");
      const childPath = `${path}/${handle.name}`;
      safePath(childPath);
      if (handle.kind === "directory") await walk(handle, childPath);
      else {
        const file = await handle.getFile();
        signal?.throwIfAborted();
        bytes = countBytes(bytes, file);
        files.push({ file, path: childPath });
      }
    }
  }
  await walk(root, root.name);
  return files;
}

function selectAssets(entries: ArrayLike<File | LocalEntry>, source: "files" | "folder"): PlayLocalFiles {
  if (entries.length > PLAY_LOCAL_LIMITS.entries) fail("limits");
  let total = 0;
  let directory: string | undefined;
  const seen = new Set<string>();
  const candidates: { name: string; file: File }[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const file = "file" in entry ? entry.file : entry;
    total = countBytes(total, file);
    const path = source === "folder" ? ("file" in entry ? entry.path : file.webkitRelativePath) : file.name;
    if (!path && source === "folder") fail("folder_unavailable");
    const parts = safePath(path);
    const name = parts.at(-1)!;
    if ((source === "folder" && parts.length < 2) || (source === "files" && parts.length !== 1) || name !== file.name.normalize("NFC")) fail("invalid");
    if (parts.some(part => part === "__MACOSX" || part.startsWith("._")) || !ROLES.some(role => ASSETS[role].extension.test(name))) continue;
    const parent = parts.slice(0, -1).join("/");
    if (directory !== undefined && parent !== directory) fail("ambiguous");
    directory = parent;
    const key = name.toLowerCase();
    if (seen.has(key)) fail("ambiguous");
    seen.add(key);
    candidates.push({ name, file });
  }

  function pick(role: keyof PlayLocalFiles) {
    const { standard, extension } = ASSETS[role];
    const preferred = candidates.filter(({ name }) => standard.test(name));
    const matches = preferred.length ? preferred : candidates.filter(({ name }) => extension.test(name));
    if (matches.length > 1) fail("ambiguous");
    const file = matches[0]?.file;
    if (file && file.size > PLAY_LOCAL_LIMITS[role]) fail("limits");
    if (file?.size === 0) fail("invalid");
    return file;
  }
  const maidata = pick("maidata") ?? fail("missing_maidata");
  const audio = pick("audio") ?? fail("missing_audio");
  const cover = pick("cover");
  const video = pick("video");
  return { maidata, audio, ...(cover && { cover }), ...(video && { video }) };
}

function hasTag(bytes: Uint8Array, offset: number, value: string) {
  return [...value].every((character, index) => bytes[offset + index] === character.charCodeAt(0));
}

/** Cheap format sniff only. The playback browser still owns actual decoding. */
async function checkMedia(file: File, signal?: AbortSignal) {
  const bytes = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  signal?.throwIfAborted();
  switch (file.name.toLowerCase().split(".").at(-1)) {
    case "mp3":
      if (bytes.length >= 10 && (hasTag(bytes, 0, "ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))) return;
      break;
    case "ogg": if (bytes.length >= 27 && hasTag(bytes, 0, "OggS") && bytes[4] === 0) return; break;
    case "flac": if (hasFlacStreamInfo(bytes, file.size)) return; break;
    case "wav": {
      if (bytes.length < 44 || !hasTag(bytes, 0, "RIFF") || !hasTag(bytes, 8, "WAVE")) break;
      const header = new DataView(bytes.buffer);
      const riffEnd = 8 + header.getUint32(4, true);
      if (riffEnd < 44 || riffEnd > file.size) break;
      let format = false;
      // Skip chunks by length, not by reading their contents. Bound the number of extra reads.
      for (let offset = 12, count = 0; offset + 8 <= riffEnd && count < 32; count++) {
        const chunk = offset + 8 <= bytes.length ? bytes.subarray(offset, offset + 8)
          : new Uint8Array(await file.slice(offset, offset + 8).arrayBuffer());
        signal?.throwIfAborted();
        if (chunk.length !== 8) break;
        const size = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength).getUint32(4, true);
        const end = offset + 8 + size;
        if (end > riffEnd) break;
        if (hasTag(chunk, 0, "fmt ") && size >= 16) format = true;
        if (format && hasTag(chunk, 0, "data") && size > 0) return;
        offset = end + (size % 2);
      }
      break;
    }
    case "jpg":
    case "jpeg": if (hasTag(bytes, 0, "\xff\xd8\xff")) return; break;
    case "png": if (bytes.length >= 33 && hasTag(bytes, 0, "\x89PNG\r\n\x1a\n") && hasTag(bytes, 12, "IHDR")) return; break;
    case "webp": if (bytes.length >= 20 && hasTag(bytes, 0, "RIFF") && hasTag(bytes, 8, "WEBP")) return; break;
    case "mp4": if (bytes.length >= 16 && hasTag(bytes, 4, "ftyp")) return; break;
    case "webm":
      if (hasTag(bytes, 0, "\x1a\x45\xdf\xa3") && bytes.some((_, offset) => hasTag(bytes, offset, "\x42\x82\x84webm"))) return;
      break;
    default: break;
  }
  // The role already passed extension and size checks; this is a mismatched/corrupt container header.
  fail("invalid");
}

function readSlots(text: string) {
  // The preview parser deliberately falls back on malformed metadata and accepts duplicate slots.
  // Reject those ambiguous structures here, without re-implementing the note grammar.
  const fields = new Set<string>();
  for (const line of text.split("\n")) {
    if (!line.startsWith("&")) continue;
    const match = /^&([^=\s]+)=(.*)$/.exec(line);
    if (!match) fail("invalid");
    const key = match[1], value = match[2].trim();
    if (fields.has(key) || (key.startsWith("inote_") && !/^inote_[1-7]$/.test(key))) fail("invalid");
    if (key === "bpm" && (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value)) || Number(value) <= 0)) fail("invalid");
    if (key === "first" && (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || Math.abs(Number(value)) > 3600)) fail("invalid");
    fields.add(key);
  }
  return SLOTS.filter(slot => fields.has(`inote_${slot}`));
}

const limitLabel = (value: string) => Array.from(value.trim().slice(0, 240)).slice(0, 120).join("");

export async function inspectPlayLocalFiles(entries: ArrayLike<File | LocalEntry>, source: "files" | "folder" = "files", signal?: AbortSignal): Promise<LocalChart> {
  signal?.throwIfAborted();
  const files = selectAssets(entries, source);
  const bytes = await files.maidata.arrayBuffer();
  signal?.throwIfAborted();
  let raw: string;
  try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return fail("invalid"); }
  if (/[^\P{Cc}\t\r\n]/u.test(raw)) fail("invalid");
  const { text } = normalizeChartMaidata(raw);
  const slots = readSlots(text);
  await Promise.all((["audio", "cover", "video"] as const).map(role => {
    const file = files[role];
    return file ? checkMedia(file, signal) : undefined;
  }));
  signal?.throwIfAborted();

  let title = "";
  const difficulties: LocalDifficulty[] = [];
  for (const difficulty of slots) {
    try {
      let unsupported = false;
      const chart = parseSimaiChart(text, difficulty, {
        maxNotes: MAX_NOTES, maxDurationMs: MAX_DURATION_MS,
        onDiagnostic: () => { unsupported = true; },
      });
      if (unsupported || chart.difficulty !== difficulty || !chart.notes.length) continue;
      // Use the real player checks as well (e.g. &first can make an otherwise valid slot unplayable).
      preparePlayChart(raw, difficulty);
      title = limitLabel(chart.title);
      difficulties.push({ difficulty, level: limitLabel(chart.level[`lv_${difficulty}`] ?? "") });
    } catch (error) {
      if (error instanceof ParseLimitError) fail("limits");
      // Don't expose partially parsed or otherwise unplayable difficulties.
    }
  }
  if (!difficulties.length) fail("no_difficulties");
  return { title, difficulties, skipped: slots.length - difficulties.length, files };
}

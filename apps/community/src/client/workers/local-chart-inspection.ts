import { getAvailableDifficulties, parseSimaiChart } from "@lxns-network/maimai-chart-engine/parser";
import type { Chart } from "@lxns-network/maimai-chart-engine";
import { md5 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { Inflate } from "fflate";
import { CHART_AUDIO_NAME, CHART_TRACK_NAME, hasFlacStreamInfo } from "@/shared/chart-audio";
import { isNestedChartArchive } from "@/shared/chart-archive";
import { chartPlainText } from "@/shared/chart-metadata";
import { normalizeChartMaidata } from "@/shared/charts-maidata";
import type { ChartAssetRole, ChartDiagnostic, ChartImportSummary } from "@/shared/charts";

export type LocalChartMetadata = { title: string; artist: string };
export type LocalChartPreview = { summary: ChartImportSummary; files: Partial<Record<ChartAssetRole, Blob>> & { maidata: Blob } };
export type LocalChartInspection = LocalChartMetadata & { preview?: LocalChartPreview };
export type PreparedLocalChartFile = { path: string; sha256: string; body: Blob };
export type PreparedLocalChartFiles = { archiveSha256: string; sourceSize: number; files: PreparedLocalChartFile[] };
export type LocalChartInspectionRequest = { file: File; mode: "metadata" | "preview" | "publication" };
export type LocalChartInspectionResult = { metadata: LocalChartInspection } | { publication: PreparedLocalChartFiles } | { error: string };

const MAX_ARCHIVE = 64 * 1024 * 1024;
const MAX_ENTRIES = 128;
const MAX_EXPANDED = 128 * 1024 * 1024;
const MAX_MAIDATA = 1024 * 1024;
const MAX_AUDIO = 32 * 1024 * 1024;
const MAX_COVER = 8 * 1024 * 1024;
const MAX_PREVIEW_AUDIO = 8 * 1024 * 1024;
const MAX_PREVIEW_COVER = 2 * 1024 * 1024;
const MAX_NOTES = 100_000;
const MAX_DURATION_MS = 3_600_000;
const DIFFICULTIES = [1, 2, 3, 4, 5, 6, 7] as const;
const ZIP64_SIZE = 0xffffffff;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const utf8Filename = new TextDecoder("utf-8", { ignoreBOM: true });
const encoded = new TextEncoder();
const cp437 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";

type ZipIndex = { offset: number; end: number; count: number };
type Entry = {
  path: string; directory: boolean; ignored: boolean;
  offset: number; packed: number; size: number; method: number; checksum: number;
};
class InspectionError extends Error {}
function fail(code = "CHART_PACKAGE_INVALID"): never { throw new InspectionError(code); }

async function readAt(file: Blob, offset: number, length: number, limit = file.size) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
    offset < 0 || length < 0 || offset > limit || length > limit - offset) fail();
  return new DataView(await file.slice(offset, offset + length).arrayBuffer());
}

function uint64(view: DataView, offset: number) {
  if (offset + 8 > view.byteLength) fail();
  const value = view.getBigUint64(offset, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) fail();
  return Number(value);
}

async function readIndex(file: Blob): Promise<ZipIndex> {
  const start = Math.max(0, file.size - 65_557);
  const tail = await readAt(file, start, file.size - start);
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) !== 0x06054b50 || i + 22 + tail.getUint16(i + 20, true) !== tail.byteLength) continue;
    let count = tail.getUint16(i + 10, true), size = tail.getUint32(i + 12, true), offset = tail.getUint32(i + 16, true);
    if (tail.getUint16(i + 4, true) || tail.getUint16(i + 6, true) || tail.getUint16(i + 8, true) !== count) fail("CHART_ARCHIVE_UNSUPPORTED");
    let end = start + i;
    if (end >= 20) {
      const locator = await readAt(file, end - 20, 20);
      if (locator.getUint32(0, true) === 0x07064b50) {
        if (locator.getUint32(4, true) !== 0 || locator.getUint32(16, true) !== 1) fail("CHART_ARCHIVE_UNSUPPORTED");
        const recordOffset = uint64(locator, 8);
        const record = await readAt(file, recordOffset, 56, end - 20);
        if (record.getUint32(0, true) !== 0x06064b50 || uint64(record, 4) < 44 || uint64(record, 4) > end - 32 - recordOffset) fail();
        count = uint64(record, 32);
        if (record.getUint32(16, true) || record.getUint32(20, true) || uint64(record, 24) !== count) fail("CHART_ARCHIVE_UNSUPPORTED");
        size = uint64(record, 40);
        offset = uint64(record, 48);
        end = recordOffset;
      }
    }
    if (count > MAX_ENTRIES) fail("CHART_ENTRY_LIMIT");
    if (offset > end || size > end - offset) fail();
    return { offset, end: offset + size, count };
  }
  return fail();
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});
function updateCrc(crc: number, bytes: Uint8Array) {
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 255]!;
  return crc;
}
function crc32(bytes: Uint8Array) {
  return (updateCrc(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
}

function extraFields(view: DataView, rawName: Uint8Array) {
  const fields = new Map<number, DataView>();
  let nameCrc: number | undefined;
  for (let i = rawName.length; i + 4 <= view.byteLength;) {
    const type = view.getUint16(i, true), size = view.getUint16(i + 2, true);
    i += 4;
    if (size > view.byteLength - i) fail();
    if (!fields.has(type)) {
      if (type === 0x0001) fields.set(type, new DataView(view.buffer, i, size));
      // The CRC must match the original filename even when it is itself UTF-8.
      if (type === 0x7075 && size >= 6 && view.getUint8(i) === 1) {
        nameCrc ??= crc32(rawName);
        if (view.getUint32(i + 1, true) === nameCrc) fields.set(type, new DataView(view.buffer, i + 5, size - 5));
      }
    }
    i += size;
  }
  return fields;
}

function nameOf(raw: Uint8Array, utf8Flag: boolean, unicode?: DataView) {
  // Same Info-ZIP Unicode Path override as yauzl, then the historical ZIP code page.
  if (unicode) return utf8Filename.decode(unicode);
  if (utf8Flag) return utf8Filename.decode(raw);
  return Array.from(raw, byte => byte < 128 ? String.fromCharCode(byte) : cp437[byte - 128]).join("");
}

function parseEntry(header: DataView, info: DataView, nameLength: number): Entry {
  const flags = header.getUint16(8, true), method = header.getUint16(10, true);
  if ((flags & 0x41) || (method !== 0 && method !== 8)) fail("CHART_ARCHIVE_UNSUPPORTED");
  const rawNameBytes = new Uint8Array(info.buffer, 0, nameLength), extra = extraFields(info, rawNameBytes);
  const zip64 = extra.get(0x0001);
  let index = 0;
  function expand(value: number) {
    if (value !== ZIP64_SIZE) return value;
    if (!zip64) return fail();
    const result = uint64(zip64, index);
    index += 8;
    return result;
  }
  const size = expand(header.getUint32(24, true)), packed = expand(header.getUint32(20, true)), offset = expand(header.getUint32(42, true));
  if (header.getUint16(34, true) !== 0) fail("CHART_ARCHIVE_UNSUPPORTED");
  const rawName = nameOf(rawNameBytes, Boolean(flags & 0x800), extra.get(0x7075));
  const directory = rawName.endsWith("/");
  const mode = (header.getUint32(38, true) >>> 16) & 0o170000;
  if (mode && mode !== (directory ? 0o040000 : 0o100000)) fail("CHART_ARCHIVE_UNSUPPORTED");
  if (size > MAX_EXPANDED || (directory && size !== 0)) fail("CHART_EXPANDED_LIMIT");
  if (method === 0 && packed !== size) fail();
  const path = (directory ? rawName.slice(0, -1) : rawName).normalize("NFC"), parts = path.split("/");
  if (/^[a-z]:/i.test(path) || /[\\\p{Cc}]/u.test(path) || encoded.encode(path).length > 240 ||
    parts.length > 8 || parts.some(part => !part || part === "." || part === "..")) fail("CHART_PATH_INVALID");
  return { path, directory, ignored: parts.includes("__MACOSX") || parts.at(-1) === ".DS_Store", offset, packed, size, method, checksum: header.getUint32(16, true) };
}

async function readEntries(file: Blob, zip: ZipIndex) {
  const entries: Entry[] = [];
  const paths = new Set<string>();
  let offset = zip.offset, expanded = 0;
  for (let i = 0; i < zip.count; i++) {
    const header = await readAt(file, offset, 46, zip.end);
    if (header.getUint32(0, true) !== 0x02014b50) fail();
    const nameLength = header.getUint16(28, true), size = nameLength + header.getUint16(30, true);
    const end = offset + 46 + size + header.getUint16(32, true);
    if (end > zip.end) fail();
    const entry = parseEntry(header, await readAt(file, offset + 46, size, zip.end), nameLength);
    const key = entry.path.toLowerCase();
    if (paths.has(key)) fail("CHART_PATH_COLLISION");
    paths.add(key);
    expanded += entry.size;
    if (expanded > MAX_EXPANDED) fail("CHART_EXPANDED_LIMIT");
    entries.push(entry);
    offset = end;
  }
  return entries;
}

function chartFiles(entries: Entry[]) {
  const files = entries.filter(entry => !entry.directory && !entry.ignored);
  if (!files.length) fail("CHART_MAIDATA_MISSING");
  const prefix = `${files[0]!.path.split("/")[0]}/`;
  const wrapped = files.every(entry => entry.path.startsWith(prefix));
  return files.map(entry => {
    const name = wrapped ? entry.path.slice(prefix.length) : entry.path;
    if (name.includes("/")) fail();
    return { entry, name };
  });
}

function chooseAsset(files: ReturnType<typeof chartFiles>, preferred: RegExp, supported: RegExp, required = false, strict = required) {
  const canonical = files.filter(({ name }) => preferred.test(name));
  const matches = canonical.length ? canonical : files.filter(({ name }) => supported.test(name));
  if (strict && matches.length > 1) fail("CHART_ASSET_AMBIGUOUS");
  if (required && !matches.length) fail("CHART_MAIDATA_MISSING");
  return matches.length === 1 ? matches[0] : undefined;
}

async function entryDataOffset(file: Blob, entry: Entry, archiveEnd: number) {
  const local = await readAt(file, entry.offset, 30, archiveEnd);
  if (local.getUint32(0, true) !== 0x04034b50) fail();
  const offset = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  if (offset > archiveEnd || entry.packed > archiveEnd - offset) fail();
  return offset;
}

async function readVerifiedEntry(file: Blob, entry: Entry, offset: number, limit: number, consume: (bytes: Uint8Array) => void) {
  if (entry.size > limit) return fail("CHART_ASSET_TOO_LARGE");
  let written = 0, crc = 0xffffffff;
  function accept(bytes: Uint8Array) {
    if (bytes.length > limit - written) fail("CHART_ASSET_TOO_LARGE");
    if (bytes.length > entry.size - written) fail();
    written += bytes.length;
    crc = updateCrc(crc, bytes);
    if (bytes.length) consume(bytes);
  }
  const inflater = entry.method === 8 ? new Inflate(accept) : undefined;
  if (inflater && !entry.packed) fail();
  // Bound each inflate call as well as the retained output. A forged small ZIP size
  // cannot make a synchronous inflater allocate the expansion of the whole entry.
  const end = offset + entry.packed;
  for (let cursor = offset; cursor < end;) {
    const window = new Uint8Array(await file.slice(cursor, Math.min(end, cursor + 65_536)).arrayBuffer());
    if (inflater) {
      for (let start = 0; start < window.length; start += 1024) {
        const chunk = window.subarray(start, start + 1024);
        inflater.push(chunk, cursor + start + chunk.length === end);
      }
    } else {
      accept(window);
    }
    cursor += window.length;
  }
  if (written !== entry.size || ((crc ^ 0xffffffff) >>> 0) !== entry.checksum) fail();
}

async function verifiedEntry(file: Blob, entry: Entry, offset: number, limit: number) {
  if (entry.size < 1 || entry.size > limit) return fail("CHART_ASSET_TOO_LARGE");
  const result = new Uint8Array(entry.size);
  let written = 0;
  await readVerifiedEntry(file, entry, offset, limit, bytes => {
    result.set(bytes, written);
    written += bytes.length;
  });
  return result;
}

function extractMetadata(text: string): LocalChartMetadata {
  const fields = new Map<string, string>();
  for (const match of text.matchAll(/(?:^|[\r\n])[^\S\r\n]*&[^\S\r\n]*(title|artist)[^\S\r\n]*=([^\r\n]*)/gi)) {
    const key = match[1]!.toLowerCase();
    if (fields.has(key)) fail("CHART_METADATA_INVALID");
    let value = "", length = 0;
    for (const character of match[2]!.trim()) {
      if (length === 120) break;
      value += character;
      length++;
    }
    try { fields.set(key, chartPlainText(value, 120)); }
    catch { fail("CHART_METADATA_INVALID"); }
  }
  return { title: fields.get("title") ?? "", artist: fields.get("artist") ?? "" };
}

function chartDuration(chart: Chart) {
  // Same lead-in and playable endpoint as the persisted import summary.
  let duration = 240_000 / chart.bpm;
  for (const note of chart.notes) {
    let end = note.timingMs;
    if (note.type === "slide") {
      for (let i = 0; i < (note.allDurationMs?.length ?? 1); i++)
        end = Math.max(end, note.timingMs + (note.allDelayMs?.[i] ?? note.delayMs ?? 0) + (note.allDurationMs?.[i] ?? note.durationMs ?? 0));
    } else if ("isHoldStart" in note && note.isHoldStart) {
      end += note.duration * 60_000 / note.bpm;
    }
    duration = Math.max(duration, end);
  }
  return Math.ceil(duration);
}

function playbackSummary(source: string) {
  const normalized = normalizeChartMaidata(source);
  const available = getAvailableDifficulties(normalized.text);
  const warnings: ChartDiagnostic[] = normalized.legacy ? [{ code: "LEGACY_SINGLE_DIFFICULTY", difficulty: 4 }] : [];
  const difficulties: ChartImportSummary["difficulties"] = [];
  for (const difficulty of DIFFICULTIES) {
    if (!available[difficulty]) continue;
    try {
      let unsupported = false;
      const chart = parseSimaiChart(normalized.text, difficulty, {
        maxNotes: MAX_NOTES,
        maxDurationMs: MAX_DURATION_MS,
        onDiagnostic: () => { unsupported = true; },
      });
      const durationMs = chartDuration(chart);
      if (!unsupported && chart.difficulty === difficulty && chart.notes.length && Number.isSafeInteger(durationMs) && durationMs > 0 && durationMs <= MAX_DURATION_MS) {
        difficulties.push({
          difficulty,
          level: chart.level[`lv_${difficulty}`]?.slice(0, 120) ?? null,
          designer: chart.designer.slice(0, 120),
          noteCount: chart.notes.length,
          durationMs,
          previewSupported: true,
        });
        continue;
      }
    } catch { /* The file remains a valid local draft if a slot cannot be previewed. */ }
    warnings.push({ code: "PREVIEW_UNSUPPORTED", difficulty });
  }
  return { difficulties, warnings };
}

function tagAt(bytes: Uint8Array, offset: number, tag: string) {
  for (let index = 0; index < tag.length; index++) {
    if (bytes[offset + index] !== tag.charCodeAt(index)) return false;
  }
  return true;
}

function audioMime(bytes: Uint8Array, name: string) {
  if (/\.flac$/i.test(name)) return hasFlacStreamInfo(bytes, bytes.length) ? "audio/flac" : undefined;
  if (/\.ogg$/i.test(name) && tagAt(bytes, 0, "OggS")) return "audio/ogg";
  if (/\.wav$/i.test(name) && tagAt(bytes, 0, "RIFF") && tagAt(bytes, 8, "WAVE")) return "audio/wav";
  if (!/\.mp3$/i.test(name)) return undefined;
  if (tagAt(bytes, 0, "ID3") || (bytes[0] === 255 && ((bytes[1] ?? 0) & 0xe0) === 0xe0)) return "audio/mpeg";
  return undefined;
}

function safeCoverSize(width: number, height: number) {
  return width >= 1 && height >= 1 && width <= 4096 && height <= 4096 && width * height <= 4_000_000;
}

function pngCover(bytes: Uint8Array) {
  if (bytes.length < 33 || bytes[0] !== 0x89 || !tagAt(bytes, 1, "PNG\r\n\x1a\n") || !tagAt(bytes, 12, "IHDR")) return false;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.getUint32(8) !== 13 || !safeCoverSize(data.getUint32(16), data.getUint32(20))) return false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const end = offset + 12 + data.getUint32(offset);
    if (end > bytes.length || tagAt(bytes, offset + 4, "acTL")) return false;
    if (tagAt(bytes, offset + 4, "IDAT")) return true;
    offset = end;
  }
  return false;
}

function jpegCover(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length || marker === 0xda || marker === 0xd9) return false;
    const length = data.getUint16(offset);
    if (length < 2 || length > bytes.length - offset) return false;
    if (marker === 0xc0 || marker === 0xc2) {
      return length >= 8 && safeCoverSize(data.getUint16(offset + 5), data.getUint16(offset + 3));
    }
    offset += length;
  }
  return false;
}

function webpCover(bytes: Uint8Array) {
  if (bytes.length < 25 || !tagAt(bytes, 0, "RIFF") || !tagAt(bytes, 8, "WEBP")) return false;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.getUint32(4, true) !== bytes.length - 8) return false;
  let containsImage = false;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const start = offset + 8, length = data.getUint32(offset + 4, true);
    const end = start + length + (length % 2);
    if (end > bytes.length || tagAt(bytes, offset, "ANIM") || tagAt(bytes, offset, "ANMF")) return false;
    if (tagAt(bytes, offset, "VP8X")) {
      if (length !== 10 || ((bytes[start] ?? 0) & 2)) return false;
      const width = (data.getUint32(start + 4, true) & 0xffffff) + 1;
      const height = (data.getUint32(start + 6, true) >>> 8) + 1;
      if (!safeCoverSize(width, height)) return false;
    } else if (tagAt(bytes, offset, "VP8 ")) {
      if (containsImage || length < 10 || bytes[start + 3] !== 0x9d || bytes[start + 4] !== 1 || bytes[start + 5] !== 0x2a ||
        !safeCoverSize(data.getUint16(start + 6, true) & 0x3fff, data.getUint16(start + 8, true) & 0x3fff)) return false;
      containsImage = true;
    } else if (tagAt(bytes, offset, "VP8L")) {
      if (containsImage || length < 5 || bytes[start] !== 0x2f) return false;
      const dimensions = data.getUint32(start + 1, true);
      if (!safeCoverSize((dimensions & 0x3fff) + 1, ((dimensions >>> 14) & 0x3fff) + 1)) return false;
      containsImage = true;
    }
    offset = end;
  }
  return containsImage;
}

function coverMime(bytes: Uint8Array, name: string) {
  // Encoded size alone does not bound the decoded bitmap or animated frames.
  if (/\.png$/i.test(name) && pngCover(bytes)) return "image/png";
  if (/\.jpe?g$/i.test(name) && jpegCover(bytes)) return "image/jpeg";
  if (/\.webp$/i.test(name) && webpCover(bytes)) return "image/webp";
  return undefined;
}

async function optionalAsset(file: Blob, asset: ReturnType<typeof chooseAsset>, offsets: Map<Entry, number>, limit: number,
  identify: (bytes: Uint8Array, name: string) => string | undefined) {
  if (!asset || asset.entry.size > limit || asset.entry.packed > limit) return undefined;
  try {
    const bytes = await verifiedEntry(file, asset.entry, offsets.get(asset.entry)!, limit);
    const type = identify(bytes, asset.name);
    return type ? new Blob([bytes], { type }) : undefined;
  } catch {
    return undefined;
  }
}

async function preparePreview(file: Blob, source: string, bytes: Uint8Array<ArrayBuffer>, metadata: LocalChartMetadata,
  files: ReturnType<typeof chartFiles>, offsets: Map<Entry, number>): Promise<LocalChartPreview | undefined> {
  const { difficulties, warnings } = playbackSummary(source);
  if (!difficulties.length) return undefined;
  const audio = await optionalAsset(file, chooseAsset(files, CHART_TRACK_NAME, CHART_AUDIO_NAME), offsets, MAX_PREVIEW_AUDIO, audioMime);
  const cover = await optionalAsset(file, chooseAsset(files, /^bg\.(jpe?g|png|webp)$/i, /\.(jpe?g|png|webp)$/i), offsets, MAX_PREVIEW_COVER, coverMime);
  return {
    summary: {
      ...metadata,
      maidataMd5Base64: btoa(String.fromCharCode(...md5(bytes))),
      difficulties, warnings, audio: audio ? { mime: audio.type, size: audio.size } : null, hasCover: Boolean(cover),
    },
    files: { maidata: new Blob([bytes], { type: "text/plain;charset=utf-8" }), ...(audio && { audio }), ...(cover && { cover }) },
  };
}

async function openChartArchive(file: File) {
  if (!/\.(adx|zip)$/i.test(file.name)) fail("CHART_ARCHIVE_UNSUPPORTED");
  if (file.size > MAX_ARCHIVE) fail("FILE_TOO_LARGE");
  const zip = await readIndex(file);
  const entries = await readEntries(file, zip);
  const files = chartFiles(entries);
  const maidata = chooseAsset(files, /^maidata\.txt$/i, /\.txt$/i, true)!.entry;
  const offsets = new Map<Entry, number>();
  for (const entry of entries) {
    if (entry.directory) continue;
    offsets.set(entry, await entryDataOffset(file, entry, zip.offset));
  }
  return { entries, files, maidata, offsets };
}

function decodeMaidata(bytes: Uint8Array) {
  try { return utf8.decode(bytes); }
  catch { return fail("CHART_INVALID_UTF8"); }
}

/** A local hint only. Publishing independently checks every CRC, the chart body and media. */
export async function inspectLocalChartArchive(file: File, preview = false): Promise<LocalChartInspection> {
  const { files, maidata, offsets } = await openChartArchive(file);
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = await verifiedEntry(file, maidata, offsets.get(maidata)!, MAX_MAIDATA); }
  catch (error) { if (error instanceof InspectionError) throw error; return fail(); }
  const source = decodeMaidata(bytes);
  const metadata = extractMetadata(source);
  if (preview) {
    try {
      const prepared = await preparePreview(file, source, bytes, metadata, files, offsets);
      if (prepared) return { ...metadata, preview: prepared };
    } catch { /* Keep the original structural validation result available. */ }
  }
  return metadata;
}

const BLOB_CHUNK_SIZE = 1024 * 1024;

async function hashArchive(file: File) {
  const hash = sha256.create();
  for (let start = 0; start < file.size; start += BLOB_CHUNK_SIZE) {
    hash.update(new Uint8Array(await file.slice(start, start + BLOB_CHUNK_SIZE).arrayBuffer()));
  }
  return bytesToHex(hash.digest());
}

async function prepareLooseFile(file: File, entry: Entry, offset: number, limit: number): Promise<PreparedLocalChartFile> {
  const hash = sha256.create();
  const compressed = entry.method === 8;
  const parts: Blob[] = [];
  const chunk = new Uint8Array(compressed ? Math.min(BLOB_CHUNK_SIZE, entry.size) : 0);
  let buffered = 0;
  await readVerifiedEntry(file, entry, offset, limit, bytes => {
    hash.update(bytes);
    if (!compressed) return;
    for (let start = 0; start < bytes.length;) {
      const count = Math.min(bytes.length - start, chunk.length - buffered);
      chunk.set(bytes.subarray(start, start + count), buffered);
      buffered += count;
      start += count;
      if (buffered === chunk.length) {
        parts.push(new Blob([chunk]));
        buffered = 0;
      }
    }
  });
  if (buffered) parts.push(new Blob([chunk.subarray(0, buffered)]));
  const body = compressed ? new Blob(parts) : file.slice(offset, offset + entry.packed);
  if (isNestedChartArchive(entry.path, new Uint8Array(await body.slice(0, 512).arrayBuffer())))
    fail("CHART_ARCHIVE_UNSUPPORTED");
  return { path: entry.path, sha256: bytesToHex(hash.digest()), body };
}

/** Used only after publication is confirmed. Verify every file before returning upload payloads. */
export async function extractLocalChartFiles(file: File): Promise<PreparedLocalChartFiles> {
  const { entries, files, maidata, offsets } = await openChartArchive(file);
  const audio = chooseAsset(files, CHART_TRACK_NAME, CHART_AUDIO_NAME, false, true)?.entry;
  const cover = chooseAsset(files, /^bg\.(jpe?g|png|webp)$/i, /\.(jpe?g|png|webp)$/i, false, true)?.entry;
  const limits = new Map<Entry, number>([[maidata, MAX_MAIDATA]]);
  if (audio) limits.set(audio, MAX_AUDIO);
  if (cover) limits.set(cover, MAX_COVER);
  const loose: PreparedLocalChartFile[] = [];
  for (const entry of entries) {
    if (entry.directory) continue;
    const offset = offsets.get(entry)!;
    if (entry.ignored) {
      await readVerifiedEntry(file, entry, offset, MAX_EXPANDED, () => {});
      continue;
    }
    const limit = limits.get(entry);
    if (limit && entry.size === 0) fail("CHART_ASSET_TOO_LARGE");
    const prepared = await prepareLooseFile(file, entry, offset, limit ?? MAX_EXPANDED);
    if (entry === maidata) extractMetadata(decodeMaidata(new Uint8Array(await prepared.body.arrayBuffer())));
    loose.push(prepared);
  }
  return { archiveSha256: await hashArchive(file), sourceSize: file.size, files: loose };
}

if (typeof self !== "undefined" && typeof document === "undefined" && typeof self.postMessage === "function") {
  self.onmessage = async (event: MessageEvent<LocalChartInspectionRequest>) => {
    let result: LocalChartInspectionResult;
    const { file, mode } = event.data;
    try {
      result = mode === "publication"
        ? { publication: await extractLocalChartFiles(file) }
        : { metadata: await inspectLocalChartArchive(file, mode === "preview") };
    }
    catch (error) { result = { error: error instanceof InspectionError ? error.message : "CHART_PACKAGE_INVALID" }; }
    self.postMessage(result);
  };
}

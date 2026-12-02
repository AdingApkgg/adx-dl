import { Inflate } from "fflate";
import { chartPlainText } from "@/shared/chart-metadata";

export type LocalChartMetadata = { title: string; artist: string };
export type LocalChartInspectionResult = { metadata: LocalChartMetadata } | { error: string };

const MAX_ARCHIVE = 64 * 1024 * 1024;
const MAX_ENTRIES = 128;
const MAX_EXPANDED = 128 * 1024 * 1024;
const MAX_MAIDATA = 1024 * 1024;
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
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 255]!;
  return (crc ^ 0xffffffff) >>> 0;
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

function findMaidata(entries: Entry[]) {
  const files = entries.filter(entry => !entry.directory && !entry.ignored);
  if (!files.length) fail("CHART_MAIDATA_MISSING");
  const prefix = `${files[0]!.path.split("/")[0]}/`;
  const wrapped = files.every(entry => entry.path.startsWith(prefix));
  const names = files.map(entry => wrapped ? entry.path.slice(prefix.length) : entry.path);
  if (names.some(name => name.includes("/"))) fail();
  const canonical = files.filter((_, i) => /^maidata\.txt$/i.test(names[i]!));
  const matches = canonical.length ? canonical : files.filter((_, i) => /\.txt$/i.test(names[i]!));
  if (matches.length > 1) fail("CHART_ASSET_AMBIGUOUS");
  if (!matches[0]) return fail("CHART_MAIDATA_MISSING");
  return matches[0];
}

async function entryDataOffset(file: Blob, entry: Entry, archiveEnd: number) {
  const local = await readAt(file, entry.offset, 30, archiveEnd);
  if (local.getUint32(0, true) !== 0x04034b50) fail();
  const offset = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  if (offset > archiveEnd || entry.packed > archiveEnd - offset) fail();
  return offset;
}

async function readMaidata(file: Blob, entry: Entry, offset: number) {
  if (entry.size < 1 || entry.size > MAX_MAIDATA) return fail("CHART_ASSET_TOO_LARGE");
  if (entry.method === 0) return new Uint8Array(await file.slice(offset, offset + entry.packed).arrayBuffer());

  const result = new Uint8Array(entry.size);
  let written = 0;
  const inflater = new Inflate(bytes => {
    if (bytes.length > MAX_MAIDATA - written) fail("CHART_ASSET_TOO_LARGE");
    if (bytes.length > result.length - written) fail();
    result.set(bytes, written);
    written += bytes.length;
  });
  // Bound each inflate call as well as the retained output. A forged small ZIP size
  // cannot make a synchronous inflater allocate the expansion of the whole entry.
  const end = offset + entry.packed;
  for (let cursor = offset; cursor < end;) {
    const window = new Uint8Array(await file.slice(cursor, Math.min(end, cursor + 65_536)).arrayBuffer());
    for (let start = 0; start < window.length; start += 1024) {
      const chunk = window.subarray(start, start + 1024);
      inflater.push(chunk, cursor + start + chunk.length === end);
    }
    cursor += window.length;
  }
  if (written !== result.length) fail();
  return result;
}

function extractMetadata(bytes: Uint8Array): LocalChartMetadata {
  let text: string;
  try { text = utf8.decode(bytes); }
  catch { return fail("CHART_INVALID_UTF8"); }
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

/** A local hint only. Publishing independently checks every CRC, the chart body and media. */
export async function inspectLocalChartArchive(file: File): Promise<LocalChartMetadata> {
  if (!/\.(adx|zip)$/i.test(file.name)) fail("CHART_ARCHIVE_UNSUPPORTED");
  if (file.size > MAX_ARCHIVE) fail("FILE_TOO_LARGE");
  const zip = await readIndex(file);
  const entries = await readEntries(file, zip);
  const maidata = findMaidata(entries);
  let maidataOffset = 0;
  for (const entry of entries) {
    if (entry.directory) continue;
    const offset = await entryDataOffset(file, entry, zip.offset);
    if (entry === maidata) maidataOffset = offset;
  }
  let bytes: Uint8Array;
  try { bytes = await readMaidata(file, maidata, maidataOffset); }
  catch (error) { if (error instanceof InspectionError) throw error; return fail(); }
  if (bytes.length !== maidata.size || crc32(bytes) !== maidata.checksum) fail();
  return extractMetadata(bytes);
}

if (typeof self !== "undefined" && typeof document === "undefined" && typeof self.postMessage === "function") {
  self.onmessage = async (event: MessageEvent<File>) => {
    let result: LocalChartInspectionResult;
    try { result = { metadata: await inspectLocalChartArchive(event.data) }; }
    catch (error) { result = { error: error instanceof InspectionError ? error.message : "CHART_PACKAGE_INVALID" }; }
    self.postMessage(result);
  };
}

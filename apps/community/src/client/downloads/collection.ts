import { DOWNLOAD_CACHE_BYTES, downloadArchiveSize, downloadPlanItem, type DownloadPlanItem } from "@/shared/downloads";

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes: Uint8Array, previous = 0) {
  let crc = previous ^ 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

type ZipSource = { name: string; blob: Blob; onProgress?: (bytes: number) => void };
/** STORE ZIP composes immutable Blob parts without a second payload-sized byte buffer. */
export async function writeStoreZip(
  sources: Iterable<ZipSource> | AsyncIterable<ZipSource>,
  write: (part: Blob | Uint8Array<ArrayBuffer>) => void | Promise<void>,
  signal?: AbortSignal,
) {
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for await (const source of sources) {
    signal?.throwIfAborted();
    let crc = 0;
    for (let position = 0; position < source.blob.size; position += 1024 * 1024) {
      signal?.throwIfAborted();
      const chunk = new Uint8Array(await source.blob.slice(position, position + 1024 * 1024).arrayBuffer());
      crc = crc32(chunk, crc);
      source.onProgress?.(position + chunk.length);
    }
    const name = new TextEncoder().encode(source.name);
    const header = new Uint8Array(30 + name.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint16(12, 33, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, source.blob.size, true);
    view.setUint32(22, source.blob.size, true);
    view.setUint16(26, name.length, true);
    header.set(name, 30);

    const directory = new Uint8Array(46 + name.length);
    const d = new DataView(directory.buffer);
    d.setUint32(0, 0x02014b50, true);
    d.setUint16(4, 20, true);
    d.setUint16(6, 20, true);
    d.setUint16(8, 0x0800, true);
    d.setUint16(14, 33, true);
    d.setUint32(16, crc, true);
    d.setUint32(20, source.blob.size, true);
    d.setUint32(24, source.blob.size, true);
    d.setUint16(28, name.length, true);
    d.setUint32(42, offset, true);
    directory.set(name, 46);
    signal?.throwIfAborted();
    await write(header);
    await write(source.blob);
    central.push(directory);
    offset += header.length + source.blob.size;
  }
  const centralSize = central.reduce((total, header) => total + header.length, 0);
  const end = new Uint8Array(22), e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, central.length, true);
  e.setUint16(10, central.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);
  for (const header of central) {
    signal?.throwIfAborted();
    await write(header);
  }
  signal?.throwIfAborted();
  await write(end);
}

export async function createStoreZip(sources: Iterable<ZipSource> | AsyncIterable<ZipSource>, signal?: AbortSignal) {
  const parts: BlobPart[] = [];
  await writeStoreZip(sources, part => { parts.push(part); }, signal);
  return new Blob(parts, { type: "application/zip" });
}

export async function createZipCollection(
  files: { item: DownloadPlanItem; blob: Blob; archiveSha256?: string }[],
  signal?: AbortSignal,
  onProgress?: (publicId: string, bytes: number) => void,
) {
  if (!files.length || files.length > 50 || new Set(files.map(f => f.item.publicId)).size !== files.length ||
    files.reduce((total, f) => total + f.blob.size, 0) > DOWNLOAD_CACHE_BYTES) throw Error("BUDGET");
  const items = files.map(({ item, blob, archiveSha256 }) => {
    downloadPlanItem.parse(item);
    if (blob.size !== downloadArchiveSize(item)) throw Error("SIZE");
    const sha256 = item.files ? archiveSha256 : item.sha256;
    if (!sha256 || !/^[a-f0-9]{64}$/.test(sha256)) throw Error("SIZE");
    return { publicId: item.publicId, versionId: item.versionId, size: blob.size, sha256, path: `${item.publicId}/original.zip`, page: `/charts/${item.publicId}` };
  });
  const manifest = new Blob([JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), items }, null, 2)], { type: "application/json" });
  return createStoreZip([
    { name: "manifest.json", blob: manifest },
    ...files.map(({ item, blob }, index) => ({
      name: items[index].path,
      blob,
      onProgress: (bytes: number) => onProgress?.(item.publicId, bytes),
    })),
  ], signal);
}

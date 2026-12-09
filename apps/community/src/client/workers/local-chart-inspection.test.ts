import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { extractLocalChartFiles, inspectLocalChartArchive } from "./local-chart-inspection";

const score = strToU8("\uFEFF &TiTLe = 星の曲\r\n&ARTIST=作曲者\r\n&inote_4=(120){4}1,2,3,E");
const expected = { title: "星の曲", artist: "作曲者" };
const archive = (bytes: Uint8Array, name = "score.zip") => new File([bytes.slice().buffer as ArrayBuffer], name);

test("inspects a wrapped ADX and prefers maidata.txt to other text files", async () => {
  const bytes = zipSync({
    "星の曲/MaiDATA.txt": score,
    "星の曲/README.txt": strToU8("Not the score"),
    "__MACOSX/.DS_Store": new Uint8Array([0]),
  });
  expect(await inspectLocalChartArchive(archive(bytes, "score.adx"))).toEqual(expected);
});

test("inspects a flat STORED ZIP and accepts the only text file", async () => {
  const bytes = zipSync({ "chart.txt": score, "track.mp3": Uint8Array.of(0xff) }, { level: 0 });
  expect(await inspectLocalChartArchive(archive(bytes))).toEqual(expected);
});

test("keeps single-disk ZIP64 archives compatible", async () => {
  const zip = zipSync({ "maidata.txt": score });
  const end = zip.length - 22;
  const original = new DataView(zip.buffer, zip.byteOffset + end);
  const output = new Uint8Array(zip.length + 76);
  const view = new DataView(output.buffer);
  output.set(zip.subarray(0, end));
  output.set(zip.subarray(end), end + 76);
  view.setUint32(end, 0x06064b50, true);
  view.setBigUint64(end + 4, 44n, true);
  view.setBigUint64(end + 24, BigInt(original.getUint16(8, true)), true);
  view.setBigUint64(end + 32, BigInt(original.getUint16(10, true)), true);
  view.setBigUint64(end + 40, BigInt(original.getUint32(12, true)), true);
  view.setBigUint64(end + 48, BigInt(original.getUint32(16, true)), true);
  view.setUint32(end + 56, 0x07064b50, true);
  view.setBigUint64(end + 64, BigInt(end), true);
  view.setUint32(end + 72, 1, true);
  view.setUint16(end + 84, 0xffff, true);
  view.setUint16(end + 86, 0xffff, true);
  view.setUint32(end + 88, 0xffffffff, true);
  view.setUint32(end + 92, 0xffffffff, true);
  expect(await inspectLocalChartArchive(archive(output))).toEqual(expected);
});

test("rejects missing, ambiguous, invalid UTF-8 and corrupt score entries", async () => {
  await expect(inspectLocalChartArchive(archive(zipSync({ "track.mp3": score })))).rejects.toThrow("CHART_MAIDATA_MISSING");
  await expect(inspectLocalChartArchive(archive(zipSync({ "one.txt": score, "other.txt": score })))).rejects.toThrow("CHART_ASSET_AMBIGUOUS");
  await expect(inspectLocalChartArchive(archive(zipSync({ "maidata.txt": Uint8Array.of(0xff) })))).rejects.toThrow("CHART_INVALID_UTF8");
  const corrupted = zipSync({ "maidata.txt": score }, { level: 0 });
  const dataOffset = 30 + "maidata.txt".length;
  corrupted[dataOffset] = corrupted[dataOffset]! ^ 1;
  await expect(inspectLocalChartArchive(archive(corrupted))).rejects.toThrow("CHART_PACKAGE_INVALID");
});

test("bounds the real expansion even if the central directory falsifies the size", async () => {
  const compressed = zipSync({ "maidata.txt": new Uint8Array(2 * 1024 * 1024) }, { level: 9 });
  const view = new DataView(compressed.buffer, compressed.byteOffset);
  const index = view.getUint32(compressed.length - 6, true);
  view.setUint32(index + 24, 32, true);
  await expect(inspectLocalChartArchive(archive(compressed))).rejects.toThrow(/^CHART_(?:PACKAGE_INVALID|ASSET_TOO_LARGE)$/);
});

test("prepares actual playable difficulties and keeps the original maidata bytes", async () => {
  const mixed = strToU8("&title=Playable\n&lv_4=12+\n&des_4=谱师\n&inote_4=(120){4}1,2,3,E\n&inote_6=(120){4}E");
  const metadata = await inspectLocalChartArchive(archive(zipSync({ "maidata.txt": mixed })), true);
  expect(metadata.title).toBe("Playable");
  expect(metadata.preview?.summary).toMatchObject({
    maidataMd5Base64: createHash("md5").update(mixed).digest("base64"),
    difficulties: [{ difficulty: 4, level: "12+", designer: "谱师", durationMs: 3000, noteCount: 3, previewSupported: true }],
  });
  expect(new Uint8Array(await metadata.preview!.files.maidata.arrayBuffer())).toEqual(mixed);
});

test("an empty chart remains eligible for a local draft without a preview", async () => {
  const files = { "maidata.txt": strToU8("&title=Empty\n&artist=Artist\n&inote_4=(120){4}E") };
  expect(await inspectLocalChartArchive(archive(zipSync(files)), true)).toEqual({ title: "Empty", artist: "Artist" });
});

test("reads bounded local audio and cover and skips an oversized decoded image", async () => {
  const cover = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/axWsroAAAAASUVORK5CYII="), byte => byte.charCodeAt(0));
  const audio = new Uint8Array(46);
  const wav = new DataView(audio.buffer);
  for (const [name, offset] of [["RIFF", 0], ["WAVEfmt ", 8], ["data", 36]] as const)
    audio.set(strToU8(name), offset);
  wav.setUint32(4, 38, true);
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, 8000, true);
  wav.setUint32(28, 16000, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  wav.setUint32(40, 2, true);

  const file = () => archive(zipSync({ "song/maidata.txt": score, "song/track.wav": audio, "song/bg.png": cover }));
  expect(await inspectLocalChartArchive(file())).toEqual(expected);
  const { preview } = await inspectLocalChartArchive(file(), true);
  expect(preview?.summary.audio).toEqual({ size: audio.length, mime: "audio/wav" });
  expect(preview?.summary.hasCover).toBe(true);
  expect(preview?.files.cover?.type).toBe("image/png");
  new DataView(cover.buffer).setUint32(16, 30_000);
  const largeCover = await inspectLocalChartArchive(file(), true);
  expect(largeCover.preview?.files.cover).toBeUndefined();
  expect(largeCover.preview?.summary.difficulties).toHaveLength(1);
});

test("uses original FLAC bytes in the local preview and ignores an invalid FLAC header", async () => {
  const flac = await Bun.file(new URL("../../../test/fixtures/silence.flac", import.meta.url)).arrayBuffer();
  const audio = new Uint8Array(flac);
  const input = (bytes: Uint8Array) => archive(zipSync({ "maidata.txt": score, "track.FLAC": bytes }));
  const { preview } = await inspectLocalChartArchive(input(audio), true);
  expect(preview?.summary.audio).toEqual({ mime: "audio/flac", size: audio.length });
  expect(await preview?.files.audio?.arrayBuffer()).toEqual(flac);
  const invalid = await inspectLocalChartArchive(input(audio.subarray(0, 42)), true);
  expect(invalid.preview?.summary.audio).toBeNull();
});

test("extracts normalized original paths, exact loose bytes and archive identity for publication", async () => {
  const soundData = Uint8Array.from({ length: 1_200_000 }, (_, index) => index % 251);
  const prefix = "cafe\u0301";
  const sourceFiles = [
    [`${prefix}/maidata.txt`, score],
    [`${prefix}/data.bin`, soundData],
    [`${prefix}/empty.txt`, new Uint8Array()],
  ] as const;
  const zip = zipSync({ ...Object.fromEntries(sourceFiles), "__MACOSX/.DS_Store": Uint8Array.of(0) });
  const result = await extractLocalChartFiles(archive(zip, "song.ADX"));
  expect(result.sourceSize).toBe(zip.length);
  expect(result.archiveSha256).toBe(createHash("sha256").update(zip).digest("hex"));
  expect(result.files).toHaveLength(sourceFiles.length);
  for (const [index, [path, data]] of sourceFiles.entries()) {
    const entry = result.files[index]!;
    expect(entry.path).toBe(path.normalize("NFC"));
    expect(entry.sha256).toBe(createHash("sha256").update(data).digest("hex"));
    expect(entry.body.size).toBe(data.length);
    expect(createHash("sha256").update(new Uint8Array(await entry.body.arrayBuffer())).digest("hex")).toBe(entry.sha256);
  }
});

test("rejects nested containers by path and binary signature", async () => {
  const bytes = zipSync({ "maidata.txt": score });
  await expect(extractLocalChartFiles(archive(zipSync({ "maidata.txt": score, "pack.adx": Uint8Array.of(0) })))).rejects.toThrow("CHART_ARCHIVE_UNSUPPORTED");
  await expect(extractLocalChartFiles(archive(zipSync({ "maidata.txt": score, "sound.bin": bytes })))).rejects.toThrow("CHART_ARCHIVE_UNSUPPORTED");
});

test("publication checks ignored CRCs and rejects ambiguous preview assets", async () => {
  const ignored = ".DS_Store";
  const crcCorruption = zipSync({ [ignored]: Uint8Array.of(0), "maidata.txt": score }, { level: 0 });
  crcCorruption[30 + ignored.length] = 1;
  expect(await inspectLocalChartArchive(archive(crcCorruption))).toEqual(expected);
  await expect(extractLocalChartFiles(archive(crcCorruption))).rejects.toThrow("CHART_PACKAGE_INVALID");
  const uncertain = zipSync({ "maidata.txt": score, "first.png": Uint8Array.of(0), "second.jpg": Uint8Array.of(0) });
  await expect(extractLocalChartFiles(archive(uncertain))).rejects.toThrow("CHART_ASSET_AMBIGUOUS");
});

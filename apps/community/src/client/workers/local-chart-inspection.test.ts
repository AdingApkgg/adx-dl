import { expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { inspectLocalChartArchive } from "./local-chart-inspection";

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

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { sha256Blob, stageCasChart } from "./cas-manifest";
import { publicCasKey, publicCasUrl, type PublicCasStore } from "../storage/public-cas";
import { inspectChartPackage, inspectLooseChartAssets, looseChartSourceMime, selectLooseChartAssets } from "./package-validation";
import { readChartArtifactManifest, validateChartPreviewManifest } from "./artifact";

// A deliberately small ZIP writer keeps malformed central-directory fixtures explicit.
type ZipFixture = { name: string; bytes: Buffer; crc?: number; method?: number; external?: number; declaredSize?: number; disk?: number };
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(entries: ZipFixture[]): Buffer {
  const locals: Buffer[] = [], central: Buffer[] = []; let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name), method = entry.method ?? 0;
    const data = method === 8 ? deflateRawSync(entry.bytes) : entry.bytes;
    const crc = entry.crc ?? crc32(entry.bytes), size = entry.declaredSize ?? entry.bytes.length;
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(method, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(size, 22); local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const record = Buffer.alloc(46); record.writeUInt32LE(0x02014b50, 0); record.writeUInt16LE(0x314, 4); record.writeUInt16LE(20, 6); record.writeUInt16LE(0x800, 8); record.writeUInt16LE(method, 10); record.writeUInt32LE(crc, 16); record.writeUInt32LE(data.length, 20); record.writeUInt32LE(size, 24); record.writeUInt16LE(name.length, 28); record.writeUInt16LE(entry.disk ?? 0, 34); record.writeUInt32LE(entry.external ?? 0, 38); record.writeUInt32LE(offset, 42); central.push(record, name); offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const maidata = Buffer.from("&title=Fixture\n&inote_4=(120){4}1,2,E\n");
const directories: string[] = [];
async function fixture(entries: ZipFixture[]) {
  const directory = await mkdtemp(join(tmpdir(), "adxc-chart-package-test-")); directories.push(directory);
  const input = join(directory, "input.zip"), output = join(directory, "preview"); await writeFile(input, zip(entries));
  return { input, output };
}
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });
async function reject(entries: ZipFixture[], code: string) {
  const { input, output } = await fixture(entries);
  try { await inspectChartPackage(input, output); throw new Error("expected rejection"); }
  catch (error) { expect((error as { code: string }).code).toBe(code); }
}
describe("bounded private chart ZIP", () => {
  test("stored and deflated inputs produce deterministic artifact metadata", async () => {
    const a = await fixture([{ name: "wrapped/maidata.txt", bytes: maidata }, { name: "wrapped/.DS_Store", bytes: Buffer.from("ignored") }]);
    const b = await fixture([{ name: "maidata.txt", bytes: maidata, method: 8 }]);
    const first = await inspectChartPackage(a.input, a.output), second = await inspectChartPackage(b.input, b.output);
    expect(first.artifact.sha256).toBe(second.artifact.sha256);
    expect(first.summary.difficulties[0].noteCount).toBe(2);
    expect(first.summary.warnings).toContainEqual({ code: "AUDIO_MISSING" });
    const decoded = await readChartArtifactManifest(a.output);
    expect(decoded.manifest).toEqual(first.manifest);
    expect((await readFile(a.output)).subarray(decoded.dataStart)).toEqual(maidata);
  });
  test.each(["../maidata.txt", "a//maidata.txt", "a/./maidata.txt", "C:/maidata.txt", "a\\maidata.txt"]) ("rejects unsafe paths %s", async (name) => reject([{ name, bytes: maidata }], "CHART_PATH_INVALID"));
  test("rejects NFC/case collision, symlink and competing chart directories", async () => {
    await reject([{ name: "maidata.txt", bytes: maidata }, { name: "MAIDATA.TXT", bytes: maidata }], "CHART_PATH_COLLISION");
    await reject([{ name: "maidata.txt", bytes: maidata, external: (0o120777 << 16) >>> 0 }], "CHART_ARCHIVE_UNSUPPORTED");
    await reject([{ name: "one/maidata.txt", bytes: maidata }, { name: "two/track.mp3", bytes: Buffer.from("x") }], "CHART_PACKAGE_INVALID");
  });
  test("checks CRC and actual expansion of unselected entries too", async () => {
    await reject([{ name: "maidata.txt", bytes: maidata }, { name: ".DS_Store", bytes: Buffer.from("ignored"), crc: 123 }], "CHART_PACKAGE_INVALID");
    await reject([{ name: "maidata.txt", bytes: maidata }, { name: "ignored.bin", bytes: Buffer.from("expanded"), method: 8, declaredSize: 1 }], "CHART_PACKAGE_INVALID");
  });
  test("counts directories, rejects ambiguous assets and observes cancellation", async () => {
    await reject([...Array.from({ length: 128 }, (_, i) => ({ name: `dir${i}/`, bytes: Buffer.alloc(0) })), { name: "maidata.txt", bytes: maidata }], "CHART_ENTRY_LIMIT");
    await reject([{ name: "maidata.txt", bytes: maidata }, { name: "track.mp3", bytes: Buffer.from("x") }, { name: "track.ogg", bytes: Buffer.from("x") }], "CHART_ASSET_AMBIGUOUS");
    const { input, output } = await fixture([{ name: "maidata.txt", bytes: maidata }]);
    await expect(inspectChartPackage(input, output, AbortSignal.abort())).rejects.toThrow();
  });
  test("sniffs bounded WAV, preserves bytes, and validates asset segmentation", async () => {
    const wav = Buffer.alloc(46); wav.write("RIFF", 0); wav.writeUInt32LE(38, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(2, 40);
    const { input, output } = await fixture([{ name: "maidata.txt", bytes: maidata }, { name: "track.wav", bytes: wav }]);
    const result = await inspectChartPackage(input, output);
    expect(result.summary.audio).toEqual({ mime: "audio/wav", size: 46 });
    const audio = result.manifest.assets[1];
    expect(audio.offset).toBe(maidata.length);
    expect(() => validateChartPreviewManifest({ ...result.manifest, assets: [{ ...result.manifest.assets[0], offset: 1 }, audio] }, result.artifact.size)).toThrow();
    expect(() => validateChartPreviewManifest(result.manifest, result.artifact.size + 1)).toThrow();
    await reject([{ name: "maidata.txt", bytes: maidata }, { name: "track.mp3", bytes: wav }], "CHART_ASSET_INVALID");
  });
  test("recognizes FLAC in a ZIP, preserves the preview bytes and rejects bad headers", async () => {
    const flac = await Bun.file(new URL("../../../test/fixtures/silence.flac", import.meta.url)).arrayBuffer();
    const track = Buffer.from(flac);
    const { input, output } = await fixture([{ name: "maidata.txt", bytes: maidata }, { name: "TRACK.FLAC", bytes: track }]);
    const result = await inspectChartPackage(input, output);
    expect(result.summary.audio).toEqual({ mime: "audio/flac", size: track.length });
    expect(result.summary.warnings).not.toContainEqual({ code: "AUDIO_MISSING" });
    const { dataStart } = await readChartArtifactManifest(output);
    expect((await readFile(output)).subarray(dataStart + maidata.length)).toEqual(track);
    for (const invalid of [track.subarray(0, 42), Buffer.from("not audio"), Buffer.from([4, 5, 6])]) {
      await reject([{ name: "maidata.txt", bytes: maidata }, { name: "track.flac", bytes: invalid }], "CHART_ASSET_INVALID");
    }
    await reject([{ name: "maidata.txt", bytes: maidata }, { name: "track.wav", bytes: track }], "CHART_ASSET_INVALID");
    await reject([{ name: "maidata.txt", bytes: maidata }, { name: "track.flac", bytes: track }, { name: "track.wav", bytes: track }], "CHART_ASSET_AMBIGUOUS");
  });

  test("cancels during actual extraction and removes every owned selected scratch file", async () => {
    const { input, output } = await fixture([{ name: "maidata.txt", bytes: maidata }, { name: "track.mp3", bytes: Buffer.alloc(4 * 1024 * 1024), method: 8 }]);
    const controller = new AbortController(); let interruptedExtraction = false;
    const timer = setInterval(async () => {
      try {
        const names = await readdir(join(input, "..")), scratch = names.find((name) => name.startsWith(".chart-selected-"));
        if (scratch && (await stat(join(input, "..", scratch, "audio"))).size > 0) { interruptedExtraction = true; controller.abort(new Error("cancelled by owner")); }
      } catch { /* The target only exists while the owned extraction is running. */ }
    }, 1);
    try { await expect(inspectChartPackage(input, output, controller.signal)).rejects.toThrow("cancelled by owner"); }
    finally { clearInterval(timer); }
    expect(interruptedExtraction).toBe(true);
    expect((await readdir(join(input, ".."))).filter((name) => name.startsWith(".chart-selected-"))).toEqual([]);
    await expect(stat(output)).rejects.toThrow();
  });
  test("rejects the central disk-start field even when the EOCD claims a single disk", async () => {
    await reject([{ name: "maidata.txt", bytes: maidata, disk: 1 }], "CHART_ARCHIVE_UNSUPPORTED");
  });
});

describe("direct loose chart assets", () => {
  test("selects wrapped entries without renaming them and validates audio with small range reads", async () => {
    const track = Buffer.alloc(64 * 1024);
    const id3Size = 8192;
    track.write("ID3", 0); track[3] = 3; track[8] = id3Size >> 7;
    track.set([0xff, 0xfb, 0x90, 0x44], 10 + id3Size);
    const files = [
      { path: "wrapped/maidata.txt", size: maidata.length, bytes: maidata },
      { path: "wrapped/readme.txt", size: 0, bytes: Buffer.alloc(0) },
      { path: "wrapped/track.mp3", size: track.length, bytes: track },
      { path: "wrapped/movie.mp4", size: 0, bytes: Buffer.alloc(0) },
    ];
    const assets = selectLooseChartAssets(files);
    expect(assets.maidata).toBe(files[0]);
    expect(assets.audio).toBe(files[2]);
    expect(looseChartSourceMime(files[0], assets)).toBe("text/plain; charset=utf-8");
    expect(looseChartSourceMime(files[1], assets)).toBe("text/plain; charset=utf-8");
    expect(looseChartSourceMime(files[2], assets)).toBe("audio/mpeg");

    const reads: Array<[string, number, number]> = [];
    const result = await inspectLooseChartAssets(files, assets, tmpdir(), async (file, length, offset = 0) => {
      reads.push([file.path, length, offset]);
      return file.bytes.subarray(offset, offset + length);
    });
    expect(result.cover).toBeUndefined();
    expect(result.summary.audio).toEqual({ mime: "audio/mpeg", size: files[2].size });
    expect(result.summary.warnings).toContainEqual({ code: "ASSET_NOT_PREVIEWED" });
    expect(reads).toEqual([[files[0].path, maidata.length, 0], [files[2].path, 4096, 0], [files[2].path, 4, 10 + id3Size]]);
  });

  test("classifies and inspects a loose FLAC as audio/flac", async () => {
    const flac = await Bun.file(new URL("../../../test/fixtures/silence.flac", import.meta.url)).arrayBuffer();
    const files = [
      { path: "maidata.txt", size: maidata.length, bytes: maidata },
      { path: "music.FLAC", size: flac.byteLength, bytes: new Uint8Array(flac) },
    ];
    const assets = selectLooseChartAssets(files);
    expect(looseChartSourceMime(files[1], assets)).toBe("audio/flac");
    const result = await inspectLooseChartAssets(files, assets, tmpdir(), async (file, length, offset = 0) =>
      file.bytes.subarray(offset, offset + length));
    expect(result.summary.audio).toEqual({ mime: "audio/flac", size: flac.byteLength });
  });

  test("applies preview limits before any range reads and rejects truncated asset reads", async () => {
    const score = { path: "maidata.txt", size: maidata.length };
    expect(() => selectLooseChartAssets([score, { path: "wrapped/track.mp3", size: 100 }])).toThrow("CHART_PACKAGE_INVALID");
    expect(() => selectLooseChartAssets([score, { path: "track.mp3", size: 33_554_433 }])).toThrow("CHART_ASSET_TOO_LARGE");
    const files = [score];
    await expect(inspectLooseChartAssets(files, selectLooseChartAssets(files), tmpdir(), async () =>
      maidata.subarray(0, -1))).rejects.toMatchObject({ code: "CHART_ASSET_INVALID" });
  });
});

describe("chart CAS staging", () => {
  async function stage(entries: ZipFixture[], allowDigests = async (_hashes: string[]) => {}) {
    const { input } = await fixture(entries);
    const puts: string[] = [];
    const unavailable = async () => { throw new Error("Unexpected store operation"); };
    const store: PublicCasStore = {
      get: unavailable, head: unavailable, remove: unavailable,
      async put({ body, sha256, mime, sourcePath }) {
        expect(await sha256Blob(body)).toBe(sha256);
        const suffix = sourcePath?.split("/").at(-1)?.match(/\.([a-z0-9]{1,16})$/iu)?.[1].toLowerCase() ?? "bin";
        const key = sourcePath === undefined ? publicCasKey(sha256, mime) : `${sha256}.${suffix}`;
        puts.push(key);
        return { key, sha256, mime, size: body.size, url: publicCasUrl(key) };
      },
    };
    const source = Bun.file(input);
    const result = stageCasChart({
      archivePath: input, directory: join(input, ".."), archiveSha256: await sha256Blob(source),
      sourceSize: source.size, store, allowDigests,
    });
    return { puts, result, input };
  }

  test("persists individual bytes, preserves paths and reuses the maidata object for preview", async () => {
    const { result, puts, input } = await stage([
      { name: "谱面/maidata.txt", bytes: maidata },
      { name: "谱面/使用说明.bin", bytes: Buffer.from("readme") },
      { name: "谱面/空白.txt", bytes: Buffer.alloc(0) },
    ]);
    const { manifest } = await result;
    expect(manifest.files.map(file => file.path)).toEqual(["谱面/maidata.txt", "谱面/使用说明.bin", "谱面/空白.txt"]);
    expect(manifest.files[2].key).toBeNull();
    expect(manifest.preview[0].key).toBe(manifest.files[0].key!);
    expect(puts).toEqual([manifest.preview[0].key, manifest.files[1].key!]);
    expect(await readdir(join(input, ".."))).toEqual(["input.zip"]);
  });

  test("stores the original FLAC once for the package and preview", async () => {
    const flac = await Bun.file(new URL("../../../test/fixtures/silence.flac", import.meta.url)).arrayBuffer();
    const track = Buffer.from(flac);
    const { result, puts } = await stage([
      { name: "maidata.txt", bytes: maidata },
      { name: "music.flac", bytes: track },
    ]);
    const { summary, manifest } = await result;
    expect(summary.audio).toEqual({ mime: "audio/flac", size: track.length });
    const audio = manifest.preview.find(asset => asset.role === "audio");
    const source = manifest.files.find(file => file.path === "music.flac");
    if (!audio || !source?.key) throw new Error("Missing FLAC preview or source");
    expect(audio.mime).toBe("audio/flac");
    expect(audio.key).toEndWith(".flac");
    expect(audio.key).toBe(source.key);
    expect(puts.filter(key => key.endsWith(".flac"))).toEqual([audio.key]);
  });

  test("keeps source suffixes independently of preview roles and generated cover format", async () => {
    const png = await readFile(new URL("../../../test/storage/images/safe.png", import.meta.url));
    const flac = Buffer.from(await Bun.file(new URL("../../../test/fixtures/silence.flac", import.meta.url)).arrayBuffer());
    const { result } = await stage([
      { name: "score/maidata.txt", bytes: maidata },
      { name: "score/track.FLAC", bytes: flac },
      { name: "score/bg.PNG", bytes: png },
      { name: "score/readme.txt", bytes: Buffer.from("read me") },
      { name: "score/metadata.JSON", bytes: maidata },
      { name: "score/options.INI", bytes: Buffer.from("setting=1") },
      { name: "score/copy.dat", bytes: flac },
      { name: "score/LICENSE", bytes: Buffer.from("license") },
    ]);
    const { manifest } = await result;
    const source = (name: string) => manifest.files.find(file => file.path === `score/${name}`)!;
    for (const [name, suffix] of [
      ["maidata.txt", "txt"], ["track.FLAC", "flac"], ["bg.PNG", "png"], ["readme.txt", "txt"],
      ["metadata.JSON", "json"], ["options.INI", "ini"], ["copy.dat", "dat"], ["LICENSE", "bin"],
    ]) {
      const file = source(name);
      expect(file.key).toBe(`${file.sha256}.${suffix}`);
    }
    const score = manifest.preview.find(asset => asset.role === "maidata")!;
    expect(score.key).toBe(source("maidata.txt").key!);
    expect(source("metadata.JSON").sha256).toBe(score.sha256);
    expect(source("metadata.JSON").key).not.toBe(score.key);
    const audio = manifest.preview.find(asset => asset.role === "audio")!;
    expect(audio.key).toBe(source("track.FLAC").key!);
    expect(source("copy.dat").sha256).toBe(audio.sha256);
    expect(source("copy.dat").key).not.toBe(audio.key);
    const cover = manifest.preview.find(asset => asset.role === "cover")!;
    expect(cover.mime).toBe("image/jpeg");
    expect(cover.key).toBe(`${cover.sha256}.jpg`);
    expect(cover.key).not.toBe(source("bg.PNG").key);
  });

  test("denies nested package bytes and blocked digests before any PUT", async () => {
    const { result, puts } = await stage([
      { name: "maidata.txt", bytes: maidata },
      { name: "hidden.bin", bytes: zip([{ name: "x", bytes: Buffer.from("x") }]) },
    ]);
    await expect(result).rejects.toMatchObject({ code: "CHART_ARCHIVE_UNSUPPORTED" });
    const blocked = await stage([{ name: "maidata.txt", bytes: maidata }], async hashes => {
      expect(hashes).toContain(await sha256Blob(new Blob([maidata])));
      throw new Error("blocked");
    });
    await expect(blocked.result).rejects.toThrow("blocked");
    expect([...puts, ...blocked.puts]).toEqual([]);
  });
});

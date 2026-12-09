import { expect, test } from "bun:test";
import { inspectPlayLocalFiles, PLAY_LOCAL_LIMITS, readPlayLocalFolder, type PlayLocalDirectory } from "./play-local";

const maidata = (text = "&title=Night Run\n&lv_4=11+\n&inote_4=(120){4}1,2,E", name = "maidata.txt") => new File([text], name);
const wav = (name = "track.wav") => new File([
  "RIFF\x26\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x40\x1f\x00\x00\x40\x1f\x00\x00\x01\x00\x08\x00data\x02\x00\x00\x00",
  Uint8Array.of(128, 128),
], name);
const cover = new File([Uint8Array.of(0xff, 0xd8, 0xff, 0xdb)], "BG.JPG");
const video = new File(["\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"], "PV.MP4");
const withPath = (file: File, path: string): File => Object.defineProperty(file, "webkitRelativePath", { value: path });
const relative = (file: File, parent: string) => withPath(file, `${parent}/${file.name}`);

function directory(name: string, entries: Array<PlayLocalDirectory | File>): PlayLocalDirectory {
  return { kind: "directory", name, async *values() {
    for (const entry of entries) {
      yield entry instanceof File ? { kind: "file", name: entry.name, getFile: async () => entry } : entry;
    }
  } };
}

test("returns original files, prefers standard names and lists only playable slots in order", async () => {
  const score = maidata("\uFEFF  &TITLE=Night Run\r\n&LV_4=11+\r\n&INOTE_7=(120){4}4,E\r\n&INOTE_5=(120){4}2,garbage,E\r\n&INOTE_4=(120){4}1,2,E\r\n&INOTE_2=(120){4}E", "MAIDATA.TXT");
  const audio = wav();
  const loaded = await inspectPlayLocalFiles([maidata("Readme", "readme.txt"), score, audio, wav("other.wav"), cover, video]);
  expect(loaded.title).toBe("Night Run");
  expect(loaded.difficulties).toEqual([{ difficulty: 4, level: "11+" }, { difficulty: 7, level: "" }]);
  expect(loaded.skipped).toBe(2);
  expect(loaded.files.maidata).toBe(score);
  expect(loaded.files.audio).toBe(audio);
  expect(loaded.files.cover).toBe(cover);
  expect(loaded.files.video).toBe(video);
});

test("accepts BOM-normalized legacy and nonstandard unique filenames without MIME metadata", async () => {
  const score = maidata("\uFEFF  &Title=Legacy\r(125){4}1,E", "legacy.TXT");
  const audio = wav("song.WAV");
  const loaded = await inspectPlayLocalFiles([score, audio]);
  expect(loaded.title).toBe("Legacy");
  expect(loaded.difficulties).toEqual([{ difficulty: 4, level: "" }]);
  expect(loaded.files).toEqual({ maidata: score, audio });
});

test("recognizes local FLAC without MIME metadata but rejects incomplete FLAC headers", async () => {
  const flac = await Bun.file(new URL("../../../test/fixtures/silence.flac", import.meta.url)).arrayBuffer();
  const score = maidata();
  const audio = new File([flac], "song.FLAC");
  expect((await inspectPlayLocalFiles([score, audio])).files.audio).toBe(audio);
  expect((await inspectPlayLocalFiles([relative(score, "song"), relative(audio, "song")], "folder")).files.audio).toBe(audio);
  await expect(inspectPlayLocalFiles([score, new File([flac.slice(0, 42)], "track.flac")])).rejects.toMatchObject({ code: "invalid" });
});

test("only matches folder assets in one directory and ignores system sidecars", async () => {
  const score = relative(maidata(), "wrapper/chart");
  const audio = relative(wav(), "wrapper/chart");
  const result = await inspectPlayLocalFiles([score, audio, relative(maidata(), "wrapper/__MACOSX/chart")], "folder");
  expect(result.files.audio).toBe(audio);
  await expect(inspectPlayLocalFiles([score, relative(wav(), "wrapper/other")], "folder")).rejects.toMatchObject({ code: "ambiguous" });
  await expect(inspectPlayLocalFiles([score, relative(maidata(), "wrapper/other"), audio], "folder")).rejects.toMatchObject({ code: "ambiguous" });
  await expect(inspectPlayLocalFiles([score, wav()], "folder")).rejects.toMatchObject({ code: "folder_unavailable" });
  await expect(inspectPlayLocalFiles([withPath(maidata(), "wrapper/../maidata.txt"), audio], "folder")).rejects.toMatchObject({ code: "invalid" });
});

test("rejects missing and ambiguous roles, including optional roles", async () => {
  await expect(inspectPlayLocalFiles([wav()])).rejects.toMatchObject({ code: "missing_maidata" });
  await expect(inspectPlayLocalFiles([maidata()])).rejects.toMatchObject({ code: "missing_audio" });
  await expect(inspectPlayLocalFiles([maidata("one", "one.txt"), maidata("two", "two.txt"), wav()])).rejects.toMatchObject({ code: "ambiguous" });
  await expect(inspectPlayLocalFiles([maidata(), maidata("duplicate", "MAIDATA.TXT"), wav()])).rejects.toMatchObject({ code: "ambiguous" });
  await expect(inspectPlayLocalFiles([maidata(), wav(), new File(["ID3"], "track.mp3")])).rejects.toMatchObject({ code: "ambiguous" });
  await expect(inspectPlayLocalFiles([maidata(), wav(), cover, new File(["fake"], "bg.png")])).rejects.toMatchObject({ code: "ambiguous" });
  await expect(inspectPlayLocalFiles([maidata(), wav(), video, new File(["fake"], "pv.webm")])).rejects.toMatchObject({ code: "ambiguous" });
});

test("rejects empty, mismatched and corrupt files and malformed Simai metadata", async () => {
  await expect(inspectPlayLocalFiles([maidata(), new File([], "track.wav")])).rejects.toMatchObject({ code: "invalid" });
  await expect(inspectPlayLocalFiles([maidata(), new File(["not audio"], "track.wav", { type: "audio/wav" })])).rejects.toMatchObject({ code: "invalid" });
  const truncatedWav = new File([wav().slice(0, -1)], "track.wav");
  await expect(inspectPlayLocalFiles([maidata(), truncatedWav])).rejects.toMatchObject({ code: "invalid" });
  await expect(inspectPlayLocalFiles([maidata(), wav(), new File(["<svg/>"], "bg.png")])).rejects.toMatchObject({ code: "invalid" });
  await expect(inspectPlayLocalFiles([maidata(), wav(), new File(["fake"], "pv.webm")])).rejects.toMatchObject({ code: "invalid" });
  await expect(inspectPlayLocalFiles([new File([Uint8Array.of(255)], "maidata.txt"), wav()])).rejects.toMatchObject({ code: "invalid" });
  for (const text of ["&inote_4=(120)1,E\n&inote_4=(120)2,E", "&inote_8=(120)1,E", "&first=xyz\n&inote_4=(120)1,E", "&bpm=-20\n(120)1,E"]) {
    await expect(inspectPlayLocalFiles([maidata(text), wav()])).rejects.toMatchObject({ code: "invalid" });
  }
  for (const text of ["just some text 123", "&inote_4=(120)1,garbage,E", "&inote_4=(120)E", "&first=-11\n&inote_4=(120)1,E"]) {
    await expect(inspectPlayLocalFiles([maidata(text), wav()])).rejects.toMatchObject({ code: "no_difficulties" });
  }
});

test("checks entry, per-file and whole-package bounds before reading", async () => {
  // Sparse fakes prove the size check precedes I/O without allocating tens of MiB.
  const score = maidata();
  const oversized = Object.defineProperty(wav(), "size", { value: PLAY_LOCAL_LIMITS.audio + 1 });
  const clutter = Object.defineProperty(new File([], "unknown.bin"), "size", { value: PLAY_LOCAL_LIMITS.total });
  const tooMany = { length: PLAY_LOCAL_LIMITS.entries + 1, get 0(): File { throw new Error("should not inspect any file"); } };
  for (const entries of [tooMany, [score, oversized], [score, wav(), clutter]]) {
    await expect(inspectPlayLocalFiles(entries)).rejects.toMatchObject({ code: "limits" });
  }
  const long = maidata(`&inote_4=(120){10000}${"1,".repeat(100_001)}E`);
  await expect(inspectPlayLocalFiles([long, wav()])).rejects.toMatchObject({ code: "limits" });
});

test("native directory walking preserves paths, bounds even empty subdirectories, and is abortable", async () => {
  const score = maidata(), audio = wav();
  const found = await readPlayLocalFolder(directory("wrapper", [directory("chart", [score, audio])]));
  const result = await inspectPlayLocalFiles(found, "folder");
  expect(result.files).toEqual({ maidata: score, audio });
  const emptyFolders = Array.from({ length: PLAY_LOCAL_LIMITS.entries + 1 }, (_, i) => directory(`empty-${i}`, []));
  await expect(readPlayLocalFolder(directory("chart", emptyFolders))).rejects.toMatchObject({ code: "limits" });
  const abort = new AbortController();
  abort.abort();
  await expect(readPlayLocalFolder(directory("chart", [score]), abort.signal)).rejects.toMatchObject({ name: "AbortError" });
});

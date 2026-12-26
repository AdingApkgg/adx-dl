import { expect, test } from "bun:test";
import { strToU8, unzipSync, zipSync } from "fflate";
import { packStudioArchive, readStudioArchive, readStudioSource, validateStudioMedia } from "./studio-files";

const source = "&title=练习\n&artist=Test\n&inote_4=(120){4}1,2,3,E\n";
const noMedia = { audio: null, cover: null, video: null };
const signal = () => AbortSignal.timeout(10_000);
const archive = (files: Record<string, Uint8Array>) => new File([new Uint8Array(zipSync(files))], "song.ADX");

test("edits a wrapped ADX, retaining every media byte in the canonical ZIP and reopening it", async () => {
  const audio = Uint8Array.of(79, 103, 103, 83, 0, 255);
  const cover = Uint8Array.of(137, 80, 78, 71);
  const video = Uint8Array.of(0, 0, 0, 24, 102, 116, 121, 112);
  const opened = await readStudioArchive(archive({
    "曲/Score.TXT": strToU8(`\uFEFF${source.replaceAll("\n", "\r\n")}`),
    "曲/Song.OGG": audio,
    "曲/Art.PNG": cover,
    "曲/Movie.MP4": video,
    "__MACOSX/.DS_Store": Uint8Array.of(0),
  }), signal());
  expect(opened.source).toBe(source);
  expect(opened.media.audio?.type).toBe("audio/ogg");
  expect(opened.media.cover?.type).toBe("image/png");
  expect(opened.media.video?.type).toBe("video/mp4");
  const edited = source.replace("1,2,3", "8,7,6");
  const file = await packStudioArchive(edited, opened.media, signal());
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  expect(entries).toEqual({ "maidata.txt": strToU8(edited), "track.ogg": audio, "bg.png": cover, "pv.mp4": video });
  const reopened = await readStudioArchive(file, signal());
  expect(reopened.source).toBe(edited);
  expect(reopened.media.audio?.name).toBe("track.ogg");
  expect(reopened.media.cover?.name).toBe("bg.png");
  expect(reopened.media.video?.name).toBe("pv.mp4");
}, 15_000);

test("a text-only score round trips without inventing media", async () => {
  const file = await packStudioArchive(source, noMedia, signal());
  expect(await readStudioArchive(file, signal())).toEqual({ source, media: noMedia });
});

test("the studio never silently discards extra files or replaces one asset with another", async () => {
  const extraFiles: Record<string, Uint8Array>[] = [
    { "README.txt": strToU8("Notes") },
    { "track.flac": Uint8Array.of(1), "alt.wav": Uint8Array.of(2) },
    { "other.bin": Uint8Array.of(3) },
  ];
  for (const extras of extraFiles) {
    const file = archive({ "maidata.txt": strToU8(source), ...extras });
    await expect(readStudioArchive(file, signal())).rejects.toMatchObject({ code: "STUDIO_EXTRA_FILES" });
  }
});

test("checks the entire archive before exposing assets", async () => {
  const file = archive({ "maidata.txt": strToU8(source), "../track.wav": Uint8Array.of(1) });
  await expect(readStudioArchive(file, signal())).rejects.toMatchObject({ code: "CHART_PATH_INVALID" });
});

test("loose text input enforces strict UTF-8 and a byte limit before decoding", async () => {
  const valid = new File(["\uFEFFone\r\ntwo\rthree"], "notes.TXT");
  expect(await readStudioSource(valid, signal())).toBe("one\ntwo\nthree");
  const bad = new File([Uint8Array.of(255)], "bad.txt");
  await expect(readStudioSource(bad, signal())).rejects.toMatchObject({ code: "CHART_INVALID_UTF8" });
  const large = new File(["谱".repeat(350_000)], "large.txt");
  await expect(readStudioSource(large, signal())).rejects.toMatchObject({ code: "CHART_PART_TOO_LARGE" });
  await expect(packStudioArchive("谱".repeat(350_000), noMedia, signal())).rejects.toMatchObject({ code: "CHART_PART_TOO_LARGE" });
});

test("media selection and packaging reject the same incompatible role", async () => {
  const audio = new File(["data"], "movie.webm");
  expect(() => validateStudioMedia("audio", audio)).toThrow();
  await expect(packStudioArchive(source, { ...noMedia, audio }, signal())).rejects.toMatchObject({ code: "CHART_PART_TYPE_INVALID" });
});

test("aborted reads and writes never return stale results", async () => {
  const aborted = AbortSignal.abort();
  await expect(readStudioArchive(archive({ "maidata.txt": strToU8(source) }), aborted)).rejects.toMatchObject({ name: "AbortError" });
  await expect(readStudioSource(new File([source], "score.txt"), aborted)).rejects.toMatchObject({ name: "AbortError" });
  await expect(packStudioArchive(source, noMedia, aborted)).rejects.toMatchObject({ name: "AbortError" });
});

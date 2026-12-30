import { expect, test } from "bun:test";
import { readPreferences } from "./download-preferences";

test("download selection starts with all difficulties but no video", () => {
  const prefs = readPreferences(null);
  expect(prefs.files).toEqual(["maidata.txt", "track.mp3", "bg.png"]);
  expect(prefs.slots).toBeNull();
  expect(prefs.format).toBe("simai");
  expect(readPreferences("bad JSON")).toEqual(prefs);
  expect(readPreferences('{"format":"__proto__","files":["bad"],"slots":[12]}')).toEqual(prefs);
});

test("remember files, shared chart slots and Sonolus difficulty", () => {
  const prefs = { ...readPreferences(null), format: "json", files: ["pv.mp4"], slots: [4, 6], single: 5 };
  expect(readPreferences(JSON.stringify(prefs))).toEqual(prefs);
  expect(readPreferences('{"slots":[],"files":[]}')).toMatchObject({ slots: [], files: [] });
});

test("translate old format shortcuts into selections without resetting explicit choices", () => {
  const txt = readPreferences('{"format":"simai","text":true,"files":["track.mp3"],"slots":[4,5]}');
  expect(txt.files).toEqual(["maidata.txt"]);
  expect(txt.slots).toEqual([4, 5]);
  expect(txt).not.toHaveProperty("text");
  for (const format of ["ma2", "json"]) {
    const old = { format, single: 5, slots: null, [`${format}Zip`]: false };
    expect(readPreferences(JSON.stringify(old)).slots).toEqual([5]);
    expect(readPreferences(JSON.stringify({ ...old, slots: [2, 3] })).slots).toEqual([2, 3]);
    expect(readPreferences(JSON.stringify({ ...old, [`${format}Zip`]: true })).slots).toBeNull();
    const updated = readPreferences(JSON.stringify({ format, single: 5, slots: null }));
    expect(updated.slots).toBeNull();
    expect(updated).not.toHaveProperty(`${format}Zip`);
  }
});

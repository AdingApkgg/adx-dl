import { expect, test } from "bun:test";
import { addDifficulty, blankStudio, extendGrid, fieldValue, gridCell, openingClock, setField, setOpeningClock, toggleNote } from "./studio-document";

test("new difficulties keep existing levels, notes and custom fields intact", () => {
  const source = `${blankStudio("Test").source}&custom=123\n &Lv_4 =12+`;
  expect(fieldValue(source, "lv_4")).toBe("12+");
  const next = addDifficulty(source, 4, 150)!;
  expect(next.source).toStartWith(source);
  expect(next.source).toContain("&inote_4=(150){8}");
  expect(next.source[next.offset]).toBe(",");
  expect(addDifficulty(next.source, 4, 160)).toBeNull();
  expect(addDifficulty("(120){4}1,2,E", 5, 120)).toBeNull();
  const updated = setField(next.source, next.offset, "lv_4", "13");
  expect(updated.source).toBe(next.source.replace("12+", "13"));
  expect(updated.source[updated.offset]).toBe(",");
});

test("placing and removing simultaneous notes touches only that cell", () => {
  const raw = "(150){8}\n 1/3b ,";
  const edit = toggleNote(raw, gridCell(raw, { start: 0, end: raw.length })!, 5, "Hold");
  expect(edit.source).toBe("(150){8}\n 1/3b/5h[4:1] ,");
  const updated = toggleNote(edit.source, gridCell(edit.source, { start: 0, end: edit.source.length })!, 5, "Hold");
  expect(updated.source).toBe(raw);
  expect(toggleNote(",", gridCell(",", { start: 0, end: 1 })!, 8, "Touch")).toEqual({ source: "B8,", offset: 2 });
  for (const text of ["1-5[4:1],", "1/1b,", "|| Comment\n1,", "1x,", "E"]) {
    expect(gridCell(text, { start: 0, end: text.length })).toBeNull();
  }
});

test("extend before the selected difficulty terminator only", () => {
  const remaining = "&inote_3=(120){4}4,E";
  const original = `1,E\n${remaining}`;
  const next = extendGrid(original, 4)!;
  expect(next.source).toBe(`1,\n,,,,,,,,\nE\n${remaining}`);
  expect(next.source[next.offset]).toBe(",");
  expect(extendGrid("1,|| E", 6)).toBeNull();
});

test("grid settings update only the selected opening clock", () => {
  const original = "&inote_3=\n(120){8}1,(150){16}5,E,\n&inote_4=(120){8}2,E";
  const clock = openingClock(original, original.indexOf("=") + 1)!;
  expect(setOpeningClock(original, clock, "157.5", "4")?.source).toBe(original.replace("(120){8}", "(157.5){4}"));
  expect(setOpeningClock(original, clock, "0", "4")).toBeNull();
  expect(setOpeningClock(original, clock, "135", "0")).toBeNull();
  expect(openingClock("1,(120){8}2,E", 0)).toBeNull();
  expect(extendGrid("1,E,", 4)?.source).toBe("1,\n,,,,,,,,\nE,");
});

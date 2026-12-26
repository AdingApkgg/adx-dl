import { expect, test } from "bun:test";
import { analyzeStudio, cellAtChartTime, cellAtOffset, cellAtTime, trackAtOffset } from "./studio-analysis";

test("maps each difficulty back to the untouched source, including normalized fields, BOM and CRLF", () => {
  const source = "\uFEFF  &TitLE =  星光\r\n&artist=🎵\r\n&lv_5=12+\r\n&inote_2=\r\n  &INOTE_5 =\r\n(120){4}1,2,E\r\n&inote_7=(150)3,E";
  const result = analyzeStudio(source);
  expect(result).toMatchObject({ title: "星光", artist: "🎵", legacy: false, diagnostics: [] });
  expect(result.difficulties.map(track => track.difficulty)).toEqual([2, 5, 7]);
  const [empty, master, utage] = result.difficulties;
  expect(empty.chart).toBeNull();
  expect(master).toMatchObject({ level: "12+", noteCount: 2, start: source.indexOf("=\r\n(120)") + 1 });
  expect(master.cells.map(cell => source.slice(cell.start, cell.end))).toEqual(["(120){4}1,", "2,", "E"]);
  expect(trackAtOffset(result, source.indexOf("(150)"))).toBe(utage);
  expect(trackAtOffset(result, source.indexOf("(120)"))).toBe(master);
  expect(trackAtOffset(result, source.indexOf("&inote_7"))).toBeUndefined();
  expect(trackAtOffset(result, source.indexOf("🎵"))).toBeUndefined();
  expect(structuredClone(result)).toEqual(result);
});

test("cursor and song clocks round-trip across rests, subdivisions, negative first and BPM changes", () => {
  const source = "&first=-0.25\n&inote_4=(120){4}1,\n ,(240){8}2,3,E";
  const track = analyzeStudio(source).difficulties[0];
  const [first, rest, change] = track.cells;
  expect(track.cells.map(cell => cell.chartSeconds)).toEqual([2, 2.5, 3, 3.125, 3.25]);
  expect(track.cells.map(cell => cell.seconds)).toEqual([-0.25, 0.25, 0.75, 0.875, 1]);
  expect(change).toMatchObject({ bpm: 240, divisor: 8, beat: 2 });
  expect(cellAtTime(track, -0.5)).toBeUndefined();
  expect(cellAtChartTime(track, 1.9)).toBeUndefined();
  expect(cellAtOffset(track, source.indexOf(","))).toBe(first);
  expect(cellAtOffset(track, source.indexOf(",") + 1)).toBe(rest);
  expect(cellAtOffset(track, 0)).toBeUndefined();
  for (const cell of track.cells) {
    expect(cellAtOffset(track, cell.start)).toBe(cell);
    expect(cellAtTime(track, cell.seconds)).toBe(cell);
    expect(cellAtChartTime(track, cell.chartSeconds + 0.05)).toBe(cell);
  }
});

test("legacy sources and slide tails use the same preroll and media offsets as playback", () => {
  const source = "&first=0.625\r\n(120){8}1-4[1##3],E";
  const result = analyzeStudio(source);
  expect(result.legacy).toBe(true);
  const [track] = result.difficulties;
  expect(track).toMatchObject({ difficulty: 4, noteCount: 1, durationMs: 6500 });
  expect(track.cells[0]).toMatchObject({ start: source.indexOf("(120)"), seconds: 0.625, chartSeconds: 2 });
  expect(structuredClone(track.chart)).toEqual(track.chart);
});

test("metadata BPM applies until a later inline change, matching the engine's actual note timestamps", () => {
  const { difficulties: [track] } = analyzeStudio("&bpm=120\n&inote_4={4}1,2,(240)3,E");
  expect(track.cells.map(cell => cell.seconds)).toEqual([0, 0.5, 1, 1.25]);
  expect(track.cells.map(cell => cell.bpm)).toEqual([120, 120, 240, 240]);
  expect(track.cells.slice(0, 3).map(cell => cell.chartSeconds * 1000))
    .toEqual(track.chart!.notes.map(note => note.timingMs));
});

test("a blank grid has editable commas and leaves room to start playback from its last cell", () => {
  const result = analyzeStudio("&title=\n&artist=\n&first=0\n&lv_5=\n&des_5=\n&inote_5=(120){8}\n,,,,,,,,\n,,,,,,,,\nE\n");
  const [track] = result.difficulties;
  expect(result.diagnostics).toEqual([]);
  expect(track.cells).toHaveLength(17);
  expect(track.noteCount).toBe(0);
  expect(track.durationMs).toBeGreaterThan(track.cells.at(-1)!.chartSeconds * 1000);
});

test("unsupported notes identify their own cell without rendering an incomplete chart", () => {
  const source = "&inote_3=(120)3,E\r\n  &INOTE_5 = (120)1,🎵,9,wrong,E";
  const { diagnostics, difficulties } = analyzeStudio(source);
  expect(diagnostics.map(d => d.code)).toEqual(["UNKNOWN_TOKEN", "NOTE_OUT_OF_RANGE", "UNKNOWN_TOKEN"]);
  expect(diagnostics[2]).toMatchObject({
    difficulty: 5, offset: source.indexOf("wrong"), line: 2,
    column: Array.from(source.split("\r\n")[1].split("wrong")[0]).length + 1,
  });
  expect(difficulties[0].chart).not.toBeNull();
  expect(difficulties[1].chart).toBeNull();
  expect(difficulties[1].cells[3].start).toBe(diagnostics[2].offset!);
});

test.each([
  ["&first=NaN\n&inote_2=(120)1,E", "CHART_METADATA_INVALID", "&first"],
  ["&inote_8=(120)1,E", "CHART_DIFFICULTY_INVALID", "&inote_8"],
  ["&inote_3=(120)1,E\n&INOTE_3=(100)2,E", "CHART_DIFFICULTY_INVALID", "&INOTE_3"],
  ["&inote_2=(0)1,E", "CHART_METADATA_INVALID", "(0)"],
  ["&inote_2=(120){0}1,E", "CHART_METADATA_INVALID", "{0}"],
  ["&inote_2=(120)1h[0#4:1],E", "CHART_METADATA_INVALID", "[0#4:1]"],
  ["&inote_5=(0.001)1,E", "CHART_COMPLEXITY_EXCEEDED", "(0.001)"],
])("invalid structural input is localized in %s", (source, code, token) => {
  expect(analyzeStudio(source).diagnostics[0]).toMatchObject({ code, offset: source.indexOf(token) });
});

test("empty documents, byte limits, line bombs and unbounded diagnostic streams are handled", () => {
  expect(analyzeStudio("").diagnostics[0]).toMatchObject({ code: "EMPTY_DIFFICULTY", offset: 0, line: 1, column: 1 });
  expect(analyzeStudio("&title=Test\n&inote_7=").diagnostics[0]).toMatchObject({
    code: "EMPTY_DIFFICULTY", difficulty: 7, line: 2, column: 10,
  });
  expect(analyzeStudio("字".repeat(350_000)).diagnostics[0].code).toBe("CHART_ASSET_TOO_LARGE");
  expect(analyzeStudio("\n".repeat(50_001)).diagnostics[0].code).toBe("CHART_COMPLEXITY_EXCEEDED");
  const { diagnostics } = analyzeStudio(`&inote_5=(120){4}${"bad,".repeat(100)}E`);
  expect(diagnostics.length).toBe(64);
  expect(diagnostics.at(-1)?.code).toBe("WARNINGS_TRUNCATED");
});

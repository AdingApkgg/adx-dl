import { expect, test } from "bun:test";
import { HANDSHAKE, PanelParser } from "./panel";

test("uses the reset, halt, 34 sensitivity writes and status command in upstream order", () => {
  expect(HANDSHAKE).toEqual([
    "{RSET}", "{HALT}",
    ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`ab", (sensor) => `{1${sensor}r2}`),
    "{STAT}",
  ]);
});

test("decodes low five bits LSB first in cabinet order, merging C halves and ignoring slot 35", () => {
  const parser = new PanelParser();
  expect(parser.push([40, 255, 255, 255, 255, 255, 255, 255, 41])).toEqual([[
    "A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8",
    "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "C",
    "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8",
    "E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8",
  ]]);
  expect(parser.push([40, 16, 1, 16, 4, 0, 0, 17, 41])).toEqual([
    ["A5", "A6", "B7", "C", "E5"],
  ]);
  expect(parser.push([40, 0, 0, 0, 2, 0, 0, 16, 41])).toEqual([["C"]]);
  expect(parser.push([40, 0, 0, 0, 0, 0, 0, 16, 41])).toEqual([[]]);
});

test("handles split frames, back-to-back frames and bad delimiters without losing a later start", () => {
  const parser = new PanelParser();
  expect(parser.push([14, 40, 99, 40, 1, 0])).toEqual([]);
  expect(parser.push([0, 0, 0, 0])).toEqual([]);
  expect(parser.push([0, 41, 99, 40, 0, 0, 0, 0, 0, 0, 0, 41])).toEqual([["A1"], []]);
  expect(parser.push([40, 40, 0, 0, 0, 0, 0, 0, 41])).toEqual([["A4"]]);
  expect(parser.push([40, 1])).toEqual([]);
  parser.reset();
  expect(parser.push([0, 0, 0, 0, 0, 0, 41])).toEqual([]);
});

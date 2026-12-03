import { expect, test } from "bun:test";
import { fingerprintChartNotation } from "./official-chart-fingerprint";

const encode = (text: string) => new TextEncoder().encode(text);
const body = "(120){4}1/5,2,3h[4:1],4-8[4:2],E";

test("matches the same difficulty after changes to attribution, slot, offset and formatting", () => {
  const original = fingerprintChartNotation(encode(`&title=Original\n&des_5=Original designer\n&inote_5=${body}`));
  const edited = fingerprintChartNotation(encode("\uFEFF &TITLE=Another title\r\n&des_7=Another designer\r\n&first=4.75\r\n&lv_7=13+\r\n &INOTE_7 = (120.000) {4} 1/5, || comment\r\n2, 3h[4:1],\r\n4-8[4:2],,,,,e,\r\n&inote_4=(150){8}1,2,8,E"));

  expect(original).toHaveLength(1);
  expect(original[0]).toMatch(/^[\da-f]{64}$/u);
  expect(edited).toContain(original[0]);
  expect(edited).toHaveLength(2);
});

test("preserves changes to the note pattern and timing", () => {
  const original = fingerprintChartNotation(encode(`&inote_5=${body}`));

  for (const changed of [body.replace("1/5", "1/6"), body.replace("{4}", "{8}"), body.replace("4:2", "4:3")]) {
    expect(fingerprintChartNotation(encode(`&inote_5=${changed}`))).not.toEqual(original);
  }
});

test("supports legacy single-difficulty source and skips empty slots", () => {
  const labelled = fingerprintChartNotation(encode(`&inote_5=${body}\n&inote_6=\n&inote_7=(120){4}0,,,E`));
  expect(labelled).toHaveLength(1);
  expect(fingerprintChartNotation(encode(`&title=Legacy\n${body}`))).toEqual(labelled);
});

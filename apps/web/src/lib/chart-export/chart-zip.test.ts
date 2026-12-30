import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { convertSong } from "../chart-shards/convert";
import { splitSource } from "../chart-shards/source";
import { chartSelection } from "./chart-zip";
import { makeDecoder } from "./decode";
import { chartDocument } from "./index";
import { selectSimai } from "./select-simai";
import { readBodies } from "./simai";

const decode = await makeDecoder(Uint8Array.from(readFileSync(new URL("./p0.wasm", import.meta.url))));
const source = [
  "\uFEFF&title=Demo", "&first=0.25", "&lv_2=5", "&des_2=other", "&first_2=0.5",
  "&inote_2=(90){4}1,E", "&chart_publisher=example", "&lv_4=10", "&inote_4=(145){4}1,3,E",
  "&des_5=author", "&lv_5=12.6", "&inote_5=(120){4}1/4h[4:1]/B3f, || comment", "E",
  "&chart_publisher_url=https://example.org",
].join("\r\n");
const parts: Uint8Array[] = [];
const song = convertSong("42", source, parts);
const doc = chartDocument(splitSource([song], Buffer.concat(parts)).get("42")!, decode, "42");

test("Simai keeps the selected sections and shared credits verbatim", () => {
  expect(selectSimai(doc.simai(), [5, 2, 4])).toBe(source);
  const subset = selectSimai(doc.simai(), [4, 5]);
  expect(subset).toBe(source.slice(0, source.indexOf("&lv_2")) + source.slice(source.indexOf("&chart_publisher")));
  expect([...readBodies(subset).keys()]).toEqual([4, 5]);
  expect(selectSimai(subset, [5])).toContain("&des_5=author\r\n&lv_5=12.6");
  expect(() => selectSimai(source, [])).toThrow();
  expect(() => selectSimai(source, [3])).toThrow();
  expect(() => selectSimai(source, [2, 2])).toThrow();
});

for (const format of ["ma2", "json"] as const) {
  test(`${format} ZIP contains only checked slots, identical to the single downloads`, async () => {
    const single = await chartSelection(doc, format, [5]);
    expect(single.extension).toBe(format === "ma2" ? "ma2" : "inote.json");
    if (format === "ma2") expect(single.timing?.resolution).toBe(doc.ma2(5).resolution);
    else expect(single.timing).toBeUndefined();
    expect(single.filename).toBe(doc[format](5).filename);
    expect(await single.blob.text()).toBe(await doc[format](5).blob.text());
    const { blob } = await chartSelection(doc, format, [5, 2]);
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const expected = [doc[format](2), doc[format](5)];
    expect(Object.keys(files)).toEqual(expected.map(file => file.filename));
    for (const file of expected) expect(new TextDecoder().decode(files[file.filename])).toBe(await file.blob.text());
    expect(blob.type).toBe("application/zip");
    for (const slots of [[], [2, 2], [2, 6]]) {
      await expect(chartSelection(doc, format, slots)).rejects.toThrow();
    }
  });
}

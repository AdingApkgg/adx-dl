import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseMa2Chart, parseSimaiChart } from "@lxns-network/maimai-chart-engine/parser";
import { convertSong } from "../chart-shards/convert";
import { splitSource } from "../chart-shards/source";
import { makeDecoder } from "./decode";
import { chartDocument } from "./index";
import { encodeLogic } from "./logic";
import { readMa2 } from "./read-ma2";
import { parseBody, readBodies } from "./simai";

const bytes = (body: string) => encodeLogic(parseBody(body)).bytes;
const decode = await makeDecoder(Uint8Array.from(readFileSync(new URL("./p0.wasm", import.meta.url))));
const exportFrom = (body: string) => chartDocument({ fields: "&title=Demo", charts: new Map([[5, bytes(body)]]) }, decode, "42");

describe("P0 chart source", () => {
  test("public outputs use raw P0 and keep credits outside the binary", async () => {
    const source = Uint8Array.from([0xc0, 0xa9, 0x07, 0x00, 0x0b, 0x61, 0x1b, 0x8a]);
    const fields = "&title=Demo\n&chart_publisher=example\n&first=0.5";
    const doc = chartDocument({ fields, charts: new Map([[5, source]]) }, decode, "42");
    expect(Object.keys(doc)).toEqual(["simai", "ma2", "json"]);
    const json = doc.json(5);
    expect(json.filename).toBe("42_5.inote.json");
    expect(json.blob.type.split(";")[0]).toBe("application/json");
    expect(Object.keys(JSON.parse(await json.blob.text()))).toEqual(["milliBpm", "events"]);
    expect(() => doc.json(7)).toThrow("Missing P0 difficulty");
    expect(doc.simai().startsWith(`${fields}\n&inote_5=`)).toBe(true);
    expect(bytes(readBodies(doc.simai()).get(5)!)).toEqual(source);
    expect(() => doc.ma2(7)).toThrow("Missing P0 difficulty");
    const output = doc.ma2(5);
    expect(output.filename).toBe("42_5.ma2");
    expect(await output.blob.text()).toContain("NMHLD\t0\t0\t3\t96");
  });

  test("converts interleaved metadata and round-trips every original byte through WASM", () => {
    const parts: Uint8Array[] = [];
    const text = [
      "\uFEFF&title=label", "&optimai_version=1.0", "&inote_2=(90){4}1,E",
      "&des_5=author", "&inote_5=(120){4}1/4h[4:1]/B3f, || comment", "E", "&publisher=example",
    ].join("\r\n");
    const song = convertSong("42", text, parts);
    expect(song.fields).toContain("&des_5=author");
    expect(song.fields).toContain("&publisher=example");
    expect(song.layout[1][2]).toContain("|| comment");
    expect(song.fields).not.toContain("&inote");
    expect(song.fields).not.toContain("(120)");
    const source = splitSource([song], Buffer.concat(parts)).get("42")!;
    const exact = chartDocument(source, decode, "42").simai();
    expect(exact).toBe(text);
    const bodies = readBodies(exact);
    expect(bytes(bodies.get(2)!)).toEqual(parts[0]);
    expect(bytes(bodies.get(5)!)).toEqual(parts[1]);
  });

  test("the decoder rejects noncanonical, truncated and oversized streams", () => {
    for (const invalid of [[], [0xc0, 0xa9, 7], [0xc0, 0xa9, 7, 29], [0xc0, 0xa9, 7, 8], [0xc0, 0xa9, 0x87, 0, 0]]) {
      expect(() => decode(Uint8Array.from(invalid))).toThrow();
    }
    expect(() => decode(new Uint8Array(262145))).toThrow();
    expect(decode(bytes("(120)1,E")).events).toHaveLength(1);
  });

  test("separates authors and original spelling from byte-identical playable streams", () => {
    const originals = [
      "&title=One\n&inote_2=(120){4}1/5,E\n&des_5=Alice\n&inote_5=(120)1-4[4:1]*-7[8:1],E",
      "\uFEFF&title=Two\r\n&inote_2=(120.000){8}51,,E\r\n&des_5=Bob\r\n&inote_5=(120)1-7[16:2]*-4[8:2], || @+3: text\r\nE\r\n",
    ];
    const logic = originals.map(text => {
      const parts: Uint8Array[] = [];
      const record = convertSong("42", text, parts);
      const binary = Buffer.concat(parts);
      const source = splitSource([record], binary).get("42")!;
      expect(chartDocument(source, decode, "42").simai()).toBe(text);
      expect(() => splitSource([{ ...record, layout: undefined }], binary)).toThrow("layout");
      return binary;
    });
    expect(logic[0]).toEqual(logic[1]);
  });

  test("canonicalizes chords, paths, equivalent notation and redundant tempo changes", () => {
    expect(bytes("(120){4}2/1,E")).toEqual(bytes("(120.000){8}12,,E"));
    expect(bytes("(120){4}1^3[4:1],E")).toEqual(bytes("(120){4}1>3[8:2],E"));
    expect(bytes("(120){4}1h[#0.5],E")).toEqual(bytes("(120){4}1h[4:1],E"));
    expect(bytes("(120){4}1-4[4:1]*-6[8:2],E")).toEqual(bytes("(120){4}1-6[4:1]*-4[8:2],E"));
    expect(bytes("(120){4}1,(130),E")).toEqual(bytes("(120){4}1,E"));
    expect(bytes("(120){4}1h[1:0],E")).not.toEqual(bytes("(120){4}1,E"));
    expect(bytes("(120){4}1h[2:1],(180),E")).not.toEqual(bytes("(120){4}1h[2:1],E"));
  });

  test("writes precise MA2 ticks across tempo boundaries, touch fireworks and BX", async () => {
    const result = exportFrom("(120){4}1bx/4h[2:1]/B3f,(180),E").ma2(5);
    expect(result.filename).toBe("42_5.ma2");
    const text = await result.blob.text();
    expect(text.startsWith("VERSION\t0.00.00\t1.05.00\n")).toBe(true);
    expect(text).toContain("BPM\t0\t96\t180.000");
    expect(text).toContain("NMHLD\t0\t0\t3\t240");
    expect(text).toContain("BXTAP\t0\t0\t0");
    expect(text).toContain("NMTTP\t0\t0\t2\tB\t1\tM1");
  });

  test("keeps a tempo 1/6,250,000 of a tick before a hold ends and removes one exactly at its end", () => {
    const after = bytes("(120){4}1h[2400000000:600000001],(180),E");
    const exact = bytes("(120){4}1h[4:1],(180),E");
    expect(decode(after).events.at(-1)).toEqual({ kind: "tempo", tick: 96, bpm: 180000 });
    expect(decode(exact).events).toHaveLength(1);
    const redundant = Uint8Array.from([...exact, ...after.slice(-4)]);
    expect(() => decode(redundant)).toThrow("Redundant terminal tempo");
  });

  test("the project MA2 player retains BX, standalone stars and cross-tempo slide waits", async () => {
    const result = exportFrom("(120){8}1bx/2$bx/3bx-6[4:1]b/4hbx[4:1],(240),E").ma2(5);
    expect(result.format).toBe("ma2");
    const parsed = parseMa2Chart(await result.blob.text(), 5);
    expect(parsed.notes.find(note => note.position === 1)).toMatchObject({ type: "break", isEx: true });
    expect(parsed.notes.find(note => note.position === 2)).toMatchObject({ type: "break", isEx: true, isStar: true });
    expect(parsed.notes.find(note => note.position === 3)).toMatchObject({
      type: "slide", isStartBreak: true, isEx: true, delayMs: 500, allDelayMs: [500], allSlideBreaks: [true],
    });
    expect(parsed.notes.find(note => note.position === 4)).toMatchObject({ isEx: true, isBreakHold: true });
  });

  test("the MA2 player computes intervals before converting to milliseconds, even far into a song", async () => {
    const result = exportFrom(`(173){1}${",".repeat(119)}1h[7:1]/2-5[7:1]/Ch[7:1],E`).ma2(5);
    const parsed = parseMa2Chart(await result.blob.text(), 5);
    const expected = 240000 / (7 * 173);
    expect(parsed.notes.find(note => note.type === "hold-start")).toMatchObject({ durationMs: expected });
    expect(parsed.notes.find(note => note.type === "touch-hold-start")).toMatchObject({ durationMs: expected });
    expect(parsed.notes.find(note => note.type === "slide")?.allDurationMs).toEqual([expected]);
    expect(parsed.notes[0].timingMs).toBe(120 * 240000 / 173);
  });

  test("gives the player the original operation order even across triplet subdivisions", () => {
    const text = "&first=0\n&inote_5=(173){12}1/2,3,,,,,,4,,,,,7-4-1[4:1],E";
    const parts: Uint8Array[] = [];
    const record = convertSong("42", text, parts);
    const source = splitSource([record], Buffer.concat(parts)).get("42")!;
    expect(parseSimaiChart(chartDocument(source, decode, "42").simai(), 5)).toStrictEqual(parseSimaiChart(text, 5));
  });

  test("increases resolution instead of rounding and retains explicit CN segments", async () => {
    const fractional = exportFrom("(120){4}1h[7:1],E").ma2(5);
    expect(fractional.format).toBe("ma2");
    expect(fractional.resolution).toBe(2688);
    expect(await fractional.blob.text()).toContain("NMHLD\t0\t0\t0\t384");
    const explicit = exportFrom("(120){4}1-4[4:1]-7[4:1],E").ma2(5);
    expect(explicit.format).toBe("ma2");
    expect(await explicit.blob.text()).toContain("CNSI_\t0\t192\t3\t0\t96\t6");
    expect(explicit.segmented).toBe(true);
    expect(encodeLogic(readMa2(await explicit.blob.text(), true)).bytes).toEqual(bytes("(120){4}1-4[4:1]-7[4:1],E"));
    const split = exportFrom("(120){4}1-4[7:1]-7[11:1],E").ma2(5);
    expect(split.resolution).toBe(384 * 7 * 11);
  });

  test("writes connected slides as ordinary CN rows and integrates the complete path once", async () => {
    const whole = await exportFrom("(120){4}1-4-7[4:1],E").ma2(5).blob.text();
    expect(whole).toContain("NMSI_\t0\t0\t0\t96\t48\t3");
    expect(whole).toContain("CNSI_\t0\t144\t3\t0\t48\t6");
    const alternate = whole.replace("96\t48\t3", "96\t20\t3").replace("144\t3\t0\t48", "116\t3\t0\t76");
    for (const text of [whole, alternate]) {
      expect(encodeLogic(readMa2(text)).bytes).toEqual(bytes("(120){4}1-4-7[4:1],E"));
      expect(parseMa2Chart(text, 5).notes[0]).toMatchObject({
        type: "slide", allDurationMs: [500], allDelayMs: [500],
        slideSegments: [{ startPos: 1, endPos: 4, type: "-" }, { startPos: 4, endPos: 7, type: "-" }],
      });
    }
    expect(() => readMa2(whole.replace("144\t3", "145\t3"))).toThrow();
    expect(() => readMa2(whole.replace("144\t3\t0", "144\t3\t1"))).toThrow();
  });

  test("keeps centre spelling in the layout and separates tracks without a common head", async () => {
    const input = "&inote_5=(120){4}C1/C2fh[4:1],1?-4[4:1]*-5[8:1],E";
    const parts: Uint8Array[] = [];
    const record = convertSong("42", input, parts);
    const doc = chartDocument(splitSource([record], Buffer.concat(parts)).get("42")!, decode, "42");
    expect(doc.simai()).toBe(input);
    expect(parts[0]).toEqual(bytes("(120){4}C/Chf[4:1],1?-4[4:1]/1?-5[8:1],E"));
    const output = doc.ma2(5);
    expect(output.format).toBe("ma2");
    expect(encodeLogic(readMa2(await output.blob.text())).bytes).toEqual(parts[0]);
    const notes = parseMa2Chart(await output.blob.text(), 5).notes;
    expect(notes.filter(n => n.type === "slide" && n.isHeadless)).toHaveLength(2);
    expect(notes.filter(n => n.position === "C")).toHaveLength(3);
  });

  test("keeps duplicate stars, ordinary tap heads, same-key paths and cross-tempo joins", async () => {
    for (const body of [
      "(120){4}1@bx-4[4:1]/7?-3[8:1],E",
      "(120){4}1-4[4:1]/1?-6[8:1]/1,E",
      "(120){4}1@-4[4:1]*-7[8:1]/1?-6[8:1],E",
      "(120){4}1$b/1?-4[4:1]/1?-5[8:1],E",
      "(120){4}1-4[4:1]*-4[4:1]/1$,E",
      "(120){4}1-4-7[4:1]/7-4-1[4:1],E",
      "(120){4}1-4-7[4:1]/7-4[8:1],E",
      "(120){4}1-4-7-2[384:1],E",
      "(120){4}1-4-7[2:1],,(240),E",
      "(142){4}2bx>5-8[0.1234##0.5678]b*-6[4:1],(193)1,E",
    ]) {
      const output = exportFrom(body).ma2(5);
      expect(output.filename).toBe("42_5.ma2");
      const text = await output.blob.text();
      expect(text).not.toMatch(/^(?:X|INOTE_)/m);
      expect(encodeLogic(readMa2(text)).bytes).toEqual(bytes(body));
    }
    const text = await exportFrom("(120){4}1@bx-4[4:1],E").ma2(5).blob.text();
    expect(parseMa2Chart(text, 5).notes[0]).toMatchObject({
      type: "slide", hasTapHead: true, isStartBreak: true, isEx: true,
    });
  });

  test("reads earlier MA2X centre aliases and independent no-head branches", async () => {
    const legacy = (await exportFrom("(120){4}1!-4-7[4:1],E").ma2(5).blob.text())
      .split("XSLIDE")[0] + [
        "XTOUCH\t0\t0\t33\t0",
        "XTOUCHHOLD\t0\t0\t34\t1\t96",
        "XSLIDE\t0\t96\t0\tNM\tFADE\tNM:96:96:SI_3\tNM:96:48:SI_4",
      ].join("\n");
    expect(encodeLogic(readMa2(legacy)).bytes).toEqual(bytes("(120){4}C/Chf[4:1],1?-4[4:1]/1?-5[8:1],E"));
    expect(() => readMa2(legacy.replace("33\t0", "35\t0"))).toThrow();
  });

  test("distinguishes the cumulative time from the individual MA2 fields", async () => {
    const body = `(173){1}${",".repeat(119)}1h[6000001:1],E`;
    const output = exportFrom(body).ma2(5);
    expect(output.resolution).toBe(24000004);
    expect(output.clock).toBe("long");
    const text = await output.blob.text();
    expect(text).toContain("NMHLD\t119\t0\t0\t4");
    expect(encodeLogic(readMa2(text)).bytes).toEqual(bytes(body));
    expect(parseMa2Chart(text, 5).notes[0]).toMatchObject({ timingMs: 120 * 240000 / 173 });
  });

  test("keeps arbitrarily large integer fields distinct from ordinary player clocks", async () => {
    const body = "(120){4}1h[10007:1]/3h[10009:1]/4h[10037:1],E";
    const output = exportFrom(body).ma2(5);
    expect(output.clock).toBe("wide");
    const text = await output.blob.text();
    expect(text).toContain("COMPATIBLE_CODE\tMA2");
    expect(encodeLogic(readMa2(text)).bytes).toEqual(bytes(body));
    expect(parseMa2Chart(text, 5).notes[0]).toMatchObject({ durationMs: 2000 / 10007 });
    expect(() => readMa2(text.replace(/^RESOLUTION\t\d+/m, `RESOLUTION\t${"1".repeat(1025)}`))).toThrow();
  });

  test("reserves extensions for features outside the supported MA2 semantics", async () => {
    for (const body of [
      "(120){4}1$/7!-3[8:1],E",
      "(120){4}1-4[4:1]-7[4:1]/7-4[4:1]-1[4:1],E",
      "(120){4}1-4[4:1]-7[4:1]/7-4-1[4:1],E",
    ]) {
      const output = exportFrom(body).ma2(5);
      expect(output.filename).toBe("42_5.ma2x");
      const text = await output.blob.text();
      expect(text.startsWith("INOTE_MA2X\t1\n")).toBe(true);
      expect(text).not.toContain("&inote");
      expect(encodeLogic(readMa2(text)).bytes).toEqual(bytes(body));
      expect(() => readMa2(text.replace("INOTE_MA2X\t1\n", ""))).toThrow();
    }
    const pop = await exportFrom("(120){4}1!-4-7[4:1],E").ma2(5).blob.text();
    expect(() => readMa2(pop.replace("NM:96:96:", "NM:96:96/0:"))).toThrow();
    expect(() => readMa2(pop.replace("SI_3,SI_6", "XXX3,SI_6"))).toThrow();
  });

  test("checks rendered text against the source independently of the WASM output", () => {
    const doc = chartDocument({ fields: "", charts: new Map([[5, bytes("(120)1,E")]]) },
      () => parseBody("(120)2,E"), "42");
    expect(() => doc.simai()).toThrow("round-trip mismatch");
    expect(() => doc.ma2(5)).toThrow("round-trip mismatch");
  });

  test("does not guess invalid, missing or duplicate source data", () => {
    for (const body of ["(120){7}1,E", "(120){4}<HS*2>1,E", "(120),E", "1,E", "(120)1"]) {
      expect(() => bytes(body)).toThrow();
    }
    expect(() => readBodies("&inote_5=a\n&inote_5=b")).toThrow("Duplicate");
  });
});

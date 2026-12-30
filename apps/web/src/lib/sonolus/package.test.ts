import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { chartDocument } from "../chart-export";
import { makeDecoder } from "../chart-export/decode";
import { encodeLogic } from "../chart-export/logic";
import { parseBody } from "../chart-export/simai";
import { identify } from "./collection";
import { prepareLevel } from "./level";
import { type Level, levelBeats, minimaiLevel } from "./minimai";
import { buildCollection } from "./package";

const demo = "(150){4}1/4h[7:1],Cf,1-4-7[4:1],(180)5bx,E";
const fields = "&title=Local demo\n&artist=Artist\n&des_5=Author\n&first=1\n&first_5=-0.25\n&lv_5=12+\n&wholebpm=150";
const chart = encodeLogic(parseBody(demo));
const decode = await makeDecoder(Uint8Array.from(readFileSync(new URL("../chart-export/p0.wasm", import.meta.url))));
const doc = chartDocument({ fields, charts: new Map([[5, chart.bytes]]) }, decode, "42");
const level = await prepareLevel({ json: doc.json, simai: async () => doc.simai() }, "42", 5);
const json = (value: unknown) => strToU8(JSON.stringify(value));
const media = [
  new File(["RIFF0000WAVE", new Uint8Array(32)], "track.wav"),
  new File([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)], "bg.png"),
];

async function synthetic(options: { lite?: boolean; badHash?: boolean; missingWatch?: boolean; badSchema?: boolean; nested?: boolean } = {}) {
  // Only test bytes and declarative inputs. No engine implementation or music.
  const files: Record<string, Uint8Array> = {};
  async function add(data: Uint8Array) {
    const locator = await identify(new Blob([Uint8Array.from(data)]));
    files[locator.url.slice(1)] = data;
    return { ...locator, url: "https://example.invalid/never-fetch" };
  }
  const dummy = await add(strToU8("synthetic"));
  const archetypes = Array.from(level.inputs, ([name, fields]) => ({
    name, imports: fields.split(",").map(name => ({ name })),
  }));
  const playData = await add(gzipSync(json({ archetypes: options.badSchema ? [] : archetypes })));
  const pack = { name: "test", version: 1, texture: dummy, image: dummy, data: dummy, thumbnail: dummy, configuration: dummy, audio: dummy };
  const engine = {
    name: "minimai", version: 13, skin: { ...pack, version: 4 }, background: { ...pack, version: 2 },
    particle: { ...pack, version: 3 }, effect: { ...pack, version: 5 },
    watchData: options.missingWatch ? undefined : dummy, tutorialData: dummy, previewData: dummy,
    playData, thumbnail: dummy, configuration: dummy,
  };
  if (options.badHash) files[`sonolus/repository/${dummy.hash}`] = strToU8("changed");
  files["sonolus/package"] = json({ shouldUpdate: Boolean(options.lite) });
  files["sonolus/engines/list"] = json({ items: options.nested ? [] : [engine] });
  files["sonolus/levels/list"] = json({ items: [{ name: "other-level", engine }] });
  files["unrelated.txt"] = strToU8("not a resource");
  return new Blob([Uint8Array.from(zipSync(files))]);
}

test("exports a self-contained Full SCP with the selected level and exact source", async () => {
  const packed = await buildCollection(level, await synthetic({ nested: true }), media, "Source credit");
  expect(packed.filename).toBe("42_5.scp");
  const files = unzipSync(new Uint8Array(await packed.blob.arrayBuffer()));
  const read = (name: string) => JSON.parse(strFromU8(files[`sonolus/${name}`]));
  expect(read("package").shouldUpdate).toBe(false);
  expect(read("info").description).toBe("Source credit");
  const { items } = read("levels/list");
  expect(items).toHaveLength(1);
  const [item] = items;
  expect(item).toMatchObject({ name: "inote-42-5", artists: "Artist", author: "Author", rating: 12 });
  const decoded: Level = JSON.parse(strFromU8(gunzipSync(files[item.data.url.slice(1)])));
  expect(decoded.bgmOffset).toBe(-0.25);
  expect(decoded.entities[0].data[0]).toEqual({ name: "countInBpm", value: 150 });
  expect(decoded.entities.find(e => e.archetype === "EachHoldNote")?.data)
    .toContainEqual({ name: "holdDuration", value: 4 / 7 });
  expect(decoded.entities.find(e => e.archetype === "ConnSlideNote")?.data)
    .toContainEqual({ name: "slideDuration", value: 0 });
  expect(decoded.entities.find(e => e.archetype === "NormalSlideNote")?.data)
    .toContainEqual({ name: "slideDuration", value: 1.2 });
  expect(strFromU8(files["inote/maidata.txt"])).toBe(doc.simai());
  expect(strFromU8(files["inote/42_5.inote.json"])).toBe(await level.json.blob.text());
  expect(Object.keys(files).some(key => key.endsWith(".bin") || key === "unrelated.txt")).toBe(false);
  expect(JSON.stringify(item)).not.toContain("example.invalid");
  for (const [key, bytes] of Object.entries(files)) {
    if (key.startsWith("sonolus/repository/")) {
      expect((await identify(new Blob([Uint8Array.from(bytes)]))).url).toBe(`/${key}`);
    }
  }
});

test("takes media from the matching ADX only and validates template content", async () => {
  const template = await synthetic();
  const pack = async (body: string, timing = "&first=-.2500") => new File([Uint8Array.from(zipSync({
    "demo/maidata.txt": strToU8(`${timing}\n&inote_5=${body}`),
    "demo/track.wav": new Uint8Array(await media[0].arrayBuffer()),
    "demo/bg.png": new Uint8Array(await media[1].arrayBuffer()),
  }))], "demo.adx");
  expect((await buildCollection(level, template, [await pack(demo)], "source")).blob.size).toBeGreaterThan(1000);
  await expect(buildCollection(level, template, [await pack("(120)1,E")], "")).rejects.toThrow("Invalid local media");
  for (const timing of ["&first=-0.25\n&first_5=0", "&first=-0.25000000000000001", "&first=oops"]) {
    await expect(buildCollection(level, template, [await pack(demo, timing)], "")).rejects.toThrow("Invalid local media");
  }
  await expect(buildCollection(level, await synthetic({ lite: true }), media, "")).rejects.toThrow("Full");
  await expect(buildCollection(level, await synthetic({ badSchema: true }), media, "")).rejects.toThrow("inputs");
  await expect(buildCollection(level, await synthetic({ missingWatch: true }), media, "")).rejects.toThrow("locator");
  await expect(buildCollection(level, await synthetic({ badHash: true }), media, "")).rejects.toThrow("Corrupt");
});

test("rounds long cross-tempo ratios only once at the LevelData boundary", () => {
  expect(levelBeats({ n: 21198990578990885491263n, d: 6056769592383650000000n })).toBe(3.5000490369731883);
  const d = 1n << 53n;
  expect(levelBeats({ n: d + 1n, d })).toBe(1);
  expect(levelBeats({ n: d + 3n, d })).toBe(1 + 2 * Number.EPSILON);
  expect(levelBeats({ n: 2n * d - 1n, d })).toBe(2);
  expect(levelBeats({ n: 2n ** 2048n, d: 3n * 2n ** 2048n + 1n })).toBe(1 / 3);
});

test("preserves simultaneous touch groups, separate branches and Wi-Fi", () => {
  const parsed = encodeLogic(parseBody("(120){4}C/B1/B2,1-4[4:1]*w5[4:1],E"));
  const { entities } = minimaiLevel(parsed, 0, 0);
  const touches = entities.filter(e => e.archetype === "EachTouchNote");
  expect(touches).toHaveLength(3);
  for (const touch of touches) expect(touch.data).toContainEqual({ name: "groupSize", value: 3 });
  expect(entities.map(e => e.archetype)).toContain("DoubleStarNote");
  expect(entities.map(e => e.archetype)).toContain("EachWifiSlideNote");
});

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { buildChartShards } from "./build";
import { buildOfflineReader } from "./build-reader";
import { convertChartSources } from "./convert";
import { chartLocations } from "./reader";
import { splitSource } from "./source";

test("embeds the standalone MA2 reader without a public HTML response", () => {
  const href = buildOfflineReader(join(import.meta.dirname, "../../.."));
  const prefix = "data:text/html;charset=utf-8;base64,";
  expect(href.startsWith(prefix)).toBe(true);
  const html = Buffer.from(href.slice(prefix.length), "base64").toString("utf8");
  expect(html.startsWith("<!doctype html>")).toBe(true);
  expect(html).toContain('download="maidata.txt"');
  expect(html).toContain("default-src 'none'");
  expect(html).not.toMatch(/<script[^>]*\bsrc=/i);
});

test("publishes 64-song binary groups without a public TXT, rejects tampering and isolates credit edits", async () => {
  const root = mkdtempSync(join(tmpdir(), "inote-chart-shards-"));
  const input = join(root, "input"), source = join(root, "logic"), assets = join(root, "public");
  try {
    for (let index = 0; index < 129; index++) {
      const id = String(1000 + index);
      const dir = join(input, id);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "maidata.txt"), `&title=曲目${id}\r\n&chart_publisher=作者\n&inote_5=(120)1,E`);
    }
    const groups = await convertChartSources(input, source);
    await expect(convertChartSources(input, source)).rejects.toThrow();
    expect(groups.map(group => group.songs.length)).toEqual([64, 64, 1]);
    const index = buildChartShards(source, assets);
    const locations = chartLocations(index);
    expect(locations.size).toBe(129);
    expect(buildChartShards(source, assets)).toEqual(index);
    expect(readdirSync(assets)).toEqual(["chart-shards"]);
    for (const [group, [hash, ids]] of index.entries()) {
      const packed = readFileSync(join(assets, "chart-shards", `${hash}.pack`));
      expect(createHash("sha256").update(packed).digest("hex")).toBe(hash);
      const files = unzipSync(packed);
      expect(Object.keys(files).sort()).toEqual(["index.json", "logic.bin"]);
      const songs = splitSource(JSON.parse(strFromU8(files["index.json"])), files["logic.bin"]);
      expect([...songs.keys()]).toEqual(ids);
      for (const [id, song] of songs) {
        expect(locations.get(id)).toEqual({ group, hash });
        expect(song.fields).toContain("&chart_publisher=作者");
        expect(Array.from(song.charts.get(5)!)).toEqual([0xc0, 0xa9, 0x07, 0]);
      }
    }
    groups[1].songs[0].fields += "\n&artist=New";
    writeFileSync(join(source, "index.json"), JSON.stringify(groups));
    expect(() => buildChartShards(source, assets)).toThrow("Original Simai digest mismatch");
    const song = groups[1].songs[0];
    const original = readFileSync(join(input, song.id, "maidata.txt"), "utf8");
    song.original = createHash("sha256").update(`${original}\n&artist=New`).digest("hex");
    writeFileSync(join(source, "index.json"), JSON.stringify(groups));
    const edited = buildChartShards(source, assets);
    expect(edited[0]).toEqual(index[0]);
    expect(edited[1][0]).not.toBe(index[1][0]);
    expect(edited[2]).toEqual(index[2]);
    expect(readdirSync(join(assets, "chart-shards"))).toHaveLength(3);
    const last = join(source, groups[2].file);
    writeFileSync(last, Uint8Array.from([0xc0, 0xa9, 0x07, 1]));
    expect(() => buildChartShards(source, assets)).toThrow("digest mismatch");
    writeFileSync(last, Uint8Array.from([0xc0, 0xa9, 0x07, 0, 0]));
    expect(() => buildChartShards(source, assets)).toThrow("Trailing");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

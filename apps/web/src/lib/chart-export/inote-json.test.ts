import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { makeDecoder } from "./decode";
import { inoteJson, readInoteJson, type InoteChart } from "./inote-json";
import { encodeLogic, shapes } from "./logic";
import { parseBody } from "./simai";

const decode = await makeDecoder(Uint8Array.from(readFileSync(new URL("./p0.wasm", import.meta.url))));

test("iNote v1 keeps exact ticks, tempo, flags, sensors, branch ownership and both kinds of chain", () => {
  const body = "(150){4}1/4h[7:1],Cf/B1/E2hf[8:1],1-4-7[4:1],(180)5bx,1V75[8:1]*-4[8:1]-7[4:1],2$/3$$,E";
  const original = encodeLogic(parseBody(body)).bytes;
  const text = inoteJson(decode(original));
  const file: InoteChart = JSON.parse(text);
  expect(file.milliBpm).toBe(150000);
  expect(file.events).toContainEqual({ type: "tempo", at: 288, milliBpm: 180000 });
  expect(file.events).toContainEqual({ type: "hold", at: 0, key: 4, break: false, ex: false, length: [384, 7] });
  expect(file.events).toContainEqual({ type: "touch", at: 96, sensor: "C", firework: true });
  expect(file.events).toContainEqual({ type: "touchHold", at: 96, sensor: "E2", firework: true, length: [48, 1] });
  expect(file.events).toContainEqual({ type: "tap", at: 288, key: 5, break: true, ex: true, head: "normal" });
  const paths = file.events.flatMap(event => event.type === "slide" ? event.paths : []);
  expect(paths).toContainEqual({
    break: false, wait: [96, 1], total: [96, 1], segments: [{ shape: "-", end: 4 }, { shape: "-", end: 7 }],
  });
  expect(paths).toContainEqual({
    break: false, wait: [96, 1], lengths: [[48, 1], [96, 1]], segments: [{ shape: "-", end: 4 }, { shape: "-", end: 7 }],
  });
  expect(paths).toContainEqual({
    break: false, wait: [96, 1], total: [48, 1], segments: [{ shape: "V", via: 7, end: 5 }],
  });
  expect(encodeLogic(readInoteJson(text)).bytes).toEqual(original);
  expect(() => readInoteJson(JSON.stringify({ ...file, credit: "metadata" }))).toThrow();
});

test("the published schema covers exactly the P0 shapes and a single logic-only root", () => {
  const schema = JSON.parse(readFileSync(new URL("../../../public/schemas/inote-v1.schema.json", import.meta.url), "utf8"));
  expect(schema.additionalProperties).toBe(false);
  expect(schema.required).toEqual(["milliBpm", "events"]);
  const [regular, pivot] = schema.$defs.segment.oneOf;
  expect([...regular.properties.shape.enum, pivot.properties.shape.const].sort()).toEqual([...shapes].sort());
  expect(pivot.required).toContain("via");
  expect(schema.$defs.ratio.minItems).toBe(2);
});

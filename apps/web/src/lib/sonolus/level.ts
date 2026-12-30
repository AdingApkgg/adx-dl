import { gzipSync, strToU8 } from "fflate";
import type { readChart } from "../chart-shards/reader";
import { readInoteJson } from "../chart-export/inote-json";
import { check } from "../chart-export/logic";
import { minimaiLevel } from "./minimai";

export type PreparedLevel = Awaited<ReturnType<typeof prepareLevel>>;

export function header(simai: string, slot: number) {
  const fields = new Map<string, string>();
  for (const [, key, value] of simai.replace(/^\uFEFF/, "").matchAll(/^[ \t]*&(\w+)=([^\r\n]*)/gm)) {
    if (!key.toLowerCase().startsWith("inote_")) fields.set(key.toLowerCase(), value.trim());
  }
  // The same notes may be paired with differently trimmed audio. Compare
  // decimal offsets before converting to the player's numeric representation.
  const raw = fields.get(`first_${slot}`) || fields.get("first") || "0";
  check(raw.length <= 80 && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw), "Invalid audio offset");
  const [whole, decimal = ""] = raw.replace(/^[+-]/, "").split(".");
  const digits = decimal.replace(/0+$/, "");
  const magnitude = (whole.replace(/^0+/, "") || "0") + (digits && `.${digits}`);
  const offset = raw.startsWith("-") && magnitude !== "0" ? `-${magnitude}` : magnitude;
  return { fields, offset };
}

export async function prepareLevel(document: Pick<Awaited<ReturnType<typeof readChart>>, "json" | "simai">, id: string, slot: number) {
  check(/^\d+$/.test(id) && Number.isInteger(slot) && slot >= 1 && slot <= 7, "Invalid chart ID");
  const json = document.json(slot);
  const [text, simai] = await Promise.all([json.blob.text(), document.simai()]);
  const chart = readInoteJson(text);
  const { fields, offset } = header(simai, slot);
  const level = minimaiLevel(chart, Number(offset), Number(fields.get("wholebpm") || "0"));
  const data = gzipSync(strToU8(JSON.stringify(level)), { mtime: new Date(0) });
  const title = fields.get("title") || id;
  const levelName = fields.get(`lv_${slot}`) || "";
  const artist = fields.get("artist") || "-";
  const author = fields.get(`des_${slot}`) || fields.get("des") || "-";
  const rating = Number.parseInt(levelName, 10) || 0;
  return {
    slot, id, title, artist, author, rating, levelName, json, offset,
    name: `inote-${id}-${slot}`,
    data: new Blob([Uint8Array.from(data)], { type: "application/octet-stream" }),
    inputs: new Map(level.entities.map(entity => [entity.archetype, entity.data.map(field => field.name).sort().join(",")])),
    // Preserve attribution, original timing and spelling outside LevelData.
    simai,
  };
}

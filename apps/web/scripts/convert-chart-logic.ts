import { resolve } from "node:path";
import { convertChartSources } from "../src/lib/chart-shards/convert";

const [, , input, output] = process.argv;
if (!input || !output) throw new Error("Usage: bun scripts/convert-chart-logic.ts <adxcs> <new-output-directory>");
const groups = await convertChartSources(resolve(input), resolve(output));
console.log("Converted and verified", groups.reduce((count, group) => count + group.songs.length, 0), "songs in", groups.length, "P0 groups");

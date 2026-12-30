import type { chartDocument } from "./index";

type Document = Pick<ReturnType<typeof chartDocument>, "ma2" | "json">;

// One song, the selected difficulty slots. Use the same round-trip checked
// bytes as the individual file buttons. Never publish a partial archive.
export async function chartSelection(doc: Document, format: "ma2" | "json", slots: number[]) {
  if (!slots.length || new Set(slots).size !== slots.length) throw new Error("Invalid difficulty list");
  const entries: Record<string, Uint8Array> = {};
  const warnings = new Set<"extended" | "wide" | "long" | "custom" | "segmented">();
  for (const slot of [...slots].sort((a, b) => a - b)) {
    const ma2 = format === "ma2" ? doc.ma2(slot) : undefined;
    if (ma2) {
      if (ma2.format === "ma2x") warnings.add("extended");
      else if (ma2.clock !== "int32") warnings.add(ma2.clock);
      else if (ma2.resolution !== 384) warnings.add("custom");
      if (ma2.segmented) warnings.add("segmented");
    }
    const file = ma2 ?? doc.json(slot);
    if (slots.length === 1) {
      const timing = ma2 && { clock: ma2.clock, resolution: ma2.resolution };
      return { ...file, timing, extension: ma2?.format ?? "inote.json", warnings: [...warnings] };
    }
    if (Object.hasOwn(entries, file.filename)) throw new Error("Duplicate chart filename");
    entries[file.filename] = new Uint8Array(await file.blob.arrayBuffer());
  }
  // At most seven small text files. Keep the ZIP stable across repeated saves.
  const { zipSync } = await import("fflate");
  const bytes = zipSync(entries, { level: 6, mtime: new Date(2000, 0, 1) });
  return { filename: undefined, timing: undefined, extension: "zip", blob: new Blob([Uint8Array.from(bytes)], { type: "application/zip" }), warnings: [...warnings] };
}

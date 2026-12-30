// Filter only after the complete source has passed its digest and round-trip
// checks. Slice whole fields so spelling, timing, credits and line endings survive.
export function selectSimai(text: string, slots: readonly number[]) {
  const wanted = new Set(slots);
  if (!wanted.size || wanted.size !== slots.length) throw new Error("Invalid difficulty list");
  const found = new Set<number>();
  const headers = [...text.matchAll(/^[^\S\r\n]*&([^\r\n]*)/gm)];
  let offset = 0;
  let output = "";
  for (const [i, header] of headers.entries()) {
    const match = /^(inote|lv|des|first)_(\d+)=/i.exec(header[1]);
    if (!match) continue;
    const slot = Number(match[2]);
    if (wanted.has(slot)) {
      if (match[1].toLowerCase() === "inote") found.add(slot);
      continue;
    }
    output += text.slice(offset, header.index);
    offset = headers[i + 1]?.index ?? text.length;
  }
  if (found.size !== wanted.size) throw new Error("Missing Simai difficulty");
  if (!offset) return text;
  return (text.startsWith("\uFEFF") && !output.startsWith("\uFEFF") ? "\uFEFF" : "") + output + text.slice(offset);
}

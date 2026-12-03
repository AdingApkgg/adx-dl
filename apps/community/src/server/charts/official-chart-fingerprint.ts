import { createHash } from "node:crypto";
import { normalizeChartMaidata } from "../../shared/charts-maidata";

function notationDigest(lines: string[]): string | null {
  const notation = lines.join("")
    .replace(/\s+/gu, "")
    .replace(/\d+\.\d+/gu, value => value.replace(/0+$/u, "").replace(/\.$/u, ""))
    .replace(/,+$/u, "")
    .replace(/(?:^|,)e$/iu, "")
    .replace(/,+$/u, "");
  const notes = notation.replace(/\([^)]*\)|\{[^}]*\}|<[^>]*>/gu, "");
  if (!/[1-8a-d]/iu.test(notes)) return null;
  return createHash("sha256").update(notation).digest("hex");
}

/** Fingerprint each difficulty independently of its slot and presentation metadata. */
export function fingerprintChartNotation(maidata: Uint8Array): string[] {
  const { text } = normalizeChartMaidata(new TextDecoder("utf-8", { fatal: true }).decode(maidata));
  const digests = new Set<string>();
  let body: string[] | undefined;

  const addDifficulty = () => {
    if (!body) return;
    const digest = notationDigest(body);
    if (digest) digests.add(digest);
  };

  for (const rawLine of text.split("\n")) {
    const line = rawLine.split("||", 1)[0];
    if (line.startsWith("&")) {
      addDifficulty();
      const match = /^&inote_[1-7]=(.*)$/u.exec(line);
      body = match ? [match[1]] : undefined;
    } else {
      body?.push(line);
    }
  }
  addDifficulty();
  return [...digests];
}

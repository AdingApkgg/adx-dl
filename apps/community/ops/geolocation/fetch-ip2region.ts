import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

const ref = "d003e9ea1cbce169488cea7d7de3ac6d6fd00249"; // ip2region v3.19.0
const upstream = `https://raw.githubusercontent.com/lionsoul2014/ip2region/${ref}`;
const files = [
  { name: "ip2region_v4.xdb", bytes: 11_122_742, sha256: "a12ad5aca1277d67e525efcda531a20cc0d654ff4f087150d45bc17fca4bc260" },
  { name: "ip2region_v6.xdb", bytes: 37_277_813, sha256: "939f6b46bd2b8bec3cf7c5ceb8ba782266ae9b1f35b5ba7916700dec0b7506ed" },
] as const;
const directory = process.argv[2];
if (!directory) throw new Error("Usage: bun ops/geolocation/fetch-ip2region.ts <output-directory>");
await mkdir(directory, { recursive: true });

async function sha256(path: string) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
}

for (const asset of files) {
  const path = join(directory, asset.name);
  try {
    if (await sha256(path) === asset.sha256) continue;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    const response = await fetch(`${upstream}/data/${asset.name}`, {
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok || !response.body) throw new Error(`${asset.name}: upstream HTTP ${response.status}`);

    // Stream with a hard cap. Some proxies strip Content-Length from large upstream responses.
    const output = Bun.file(temporary).writer();
    const reader = response.body.getReader();
    let bytes = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > asset.bytes) throw new Error(`${asset.name}: unexpected response size`);
        output.write(value);
        await output.flush();
      }
    } finally {
      await output.end();
      await reader.cancel().catch(() => undefined);
    }
    if (bytes !== asset.bytes || await sha256(temporary) !== asset.sha256) {
      throw new Error(`${asset.name}: checksum mismatch`);
    }
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

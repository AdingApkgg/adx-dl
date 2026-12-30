import { BlobReader, type FileEntry, ZipReader } from "@zip.js/zip.js";
import { check } from "../chart-export/logic";

const MiB = 1024 * 1024;
const jsonLimit = 12 * MiB;

export async function withZip<T>(input: Blob, run: (archive: Archive) => Promise<T>) {
  check(input.size <= 2 ** 31 - 1, "Collection too large");
  const reader = new ZipReader(new BlobReader(input), {
    useWebWorkers: false, checkSignature: true, checkOverlappingEntry: true,
  });
  try {
    const entries = new Map<string, FileEntry>();
    for await (const entry of reader.getEntriesGenerator()) {
      if (entry.directory) continue;
      const name = entry.filename;
      check(!entries.has(name) && !entry.encrypted && entries.size < 50_000, "Invalid collection entry");
      entries.set(name, entry);
    }
    return await run(new Archive(entries));
  } finally {
    await reader.close();
  }
}

class Archive {
  private budget = 192 * MiB;
  constructor(private entries: Map<string, FileEntry>) {}

  has(path: string) {
    return this.entries.has(path);
  }

  find(pattern: RegExp) {
    const names = Array.from(this.entries.keys()).filter(name => pattern.test(name));
    check(names.length === 1, "Expected one matching asset");
    return names[0];
  }

  async read(path: string, max = 64 * MiB) {
    const file = this.entries.get(path);
    check(file && file.uncompressedSize <= Math.min(this.budget, max), "Missing or oversized resource");
    this.budget -= file.uncompressedSize;
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    await file.getData(new WritableStream<Uint8Array>({
      write(chunk) {
        size += chunk.length;
        check(size <= file.uncompressedSize, "Oversized collection entry");
        chunks.push(Uint8Array.from(chunk));
      },
    }));
    check(size === file.uncompressedSize, "Truncated collection entry");
    return new Blob(chunks);
  }

  async json(path: string) {
    return JSON.parse(await (await this.read(path, jsonLimit)).text());
  }
}

export type Resource = { url: string; hash: string };

export async function identify(blob: Blob): Promise<Resource> {
  // Sonolus resource locators are SHA-1 content addresses.
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", await blob.arrayBuffer()));
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  return { hash, url: `/sonolus/repository/${hash}` };
}

type Pack = { name: string; version: number; title?: string; subtitle?: string; author?: string };
type Engine = {
  name: string;
  version: number;
  skin: Pack;
  effect: Pack;
  particle: Pack;
  background: Pack;
  playData: Resource;
};

function copyIdentity(item: Pack) {
  const title = typeof item.title === "string" ? item.title : item.name;
  const author = typeof item.author === "string" ? item.author : "-";
  const subtitle = typeof item.subtitle === "string" ? item.subtitle : "";
  check(typeof item.name === "string" && item.name && Number.isInteger(item.version), "Missing resource identity");
  return { name: item.name, version: item.version, title, subtitle, author, tags: [] };
}

async function checkInputs(blob: Blob, inputs: Map<string, string>) {
  // Inspect declarative import names only. Never execute an engine, load
  // a template URL or trust declared archive sizes as an allocation size.
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      check(size <= 32 * MiB, "Invalid engine schema");
      chunks.push(Uint8Array.from(value));
    }
  } finally {
    await reader.cancel();
  }
  const { archetypes } = JSON.parse(await new Blob(chunks).text()) as {
    archetypes: { name: string; imports?: { name: string }[] }[];
  };
  const schema = new Map(archetypes.map(item => [item.name, (item.imports ?? []).map(field => field.name).sort().join(",")]));
  for (const [name, fields] of inputs) check(schema.get(name) === fields, "Incompatible Minimai inputs");
}

export async function loadTemplate(file: Blob, inputs: Map<string, string>, files: Map<string, Blob>) {
  return withZip(file, async archive => {
    const config = await archive.json("sonolus/package");
    check(config.shouldUpdate === false, "A Full collection is required");
    const engines: Engine[] = [];
    if (archive.has("sonolus/engines/list")) engines.push(...(await archive.json("sonolus/engines/list")).items);
    const isMinimai = (item: Engine) => item?.name === "minimai" && item.playData?.hash;
    if (!engines.some(isMinimai) && archive.has("sonolus/levels/list")) {
      const levels = await archive.json("sonolus/levels/list");
      for (const level of levels.items) if (isMinimai(level.engine)) engines.push(level.engine);
    }
    const engine = engines.find(isMinimai);
    check(engine && engine.version === 13, "Expected a Minimai v13 engine");
    async function include(resource: Resource) {
      check(/^[a-f0-9]{40}$/.test(resource?.hash), "Invalid resource locator");
      const name = `sonolus/repository/${resource.hash}`;
      let data = files.get(name);
      if (!data) {
        data = await archive.read(name);
        check((await identify(data)).hash === resource.hash, "Corrupt collection resource");
        files.set(name, data);
      }
      resource.url = `/${name}`;
      return data;
    }
    check(engine.skin?.version === 4 && engine.effect?.version === 5 &&
      engine.particle?.version === 3 && engine.background?.version === 2, "Unexpected engine resource version");
    const playData = await include(engine.playData);
    await checkInputs(playData, inputs);
    // Rebuild each item from the known slots. A template may contain
    // unrelated levels or extra remote locators which must stay behind.
    async function copy(item: Pack, keys: string[], optional: string[] = []) {
      const locators = new Map<string, Resource>();
      const resources = item as unknown as Record<string, Resource>;
      for (const key of [...keys, ...optional.filter(key => resources[key])]) {
        const resource = resources[key];
        await include(resource);
        locators.set(key, { hash: resource.hash, url: resource.url });
      }
      return { ...copyIdentity(item), ...Object.fromEntries(locators) };
    }
    return {
      ...await copy(engine, ["configuration", "thumbnail", "playData", "watchData", "previewData", "tutorialData"], ["rom"]),
      skin: await copy(engine.skin, ["thumbnail", "data", "texture"]),
      effect: await copy(engine.effect, ["thumbnail", "data", "audio"]),
      particle: await copy(engine.particle, ["thumbnail", "data", "texture"]),
      background: await copy(engine.background, ["thumbnail", "data", "image", "configuration"]),
    };
  });
}

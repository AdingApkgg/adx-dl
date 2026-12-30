import { buildArchiveBlob } from "../adx-archive";
import { check, encodeLogic } from "../chart-export/logic";
import { parseBody, readBodies } from "../chart-export/simai";
import { identify, loadTemplate, withZip } from "./collection";
import { header, type PreparedLevel } from "./level";

const sound = /(?:^|\/)track\.(?:mp3|ogg|wav)$/i;
const cover = /(?:^|\/)(?:bg|cover)\.(?:png|jpg|jpeg)$/i;
const manifest = /(?:^|\/)maidata\.txt$/i;
const identical = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

async function localMedia(files: File[], prepared: PreparedLevel) {
  if (files.length === 1 && /\.(adx|zip)$/i.test(files[0].name)) {
    return withZip(files[0], async archive => {
      const name = archive.find(manifest);
      const dir = name.slice(0, -"maidata.txt".length);
      const simai = await (await archive.read(name, 2 ** 20)).text();
      check(header(simai, prepared.slot).offset === prepared.offset, "Wrong local audio offset");
      const expected = readBodies(prepared.simai).get(prepared.slot);
      const actual = readBodies(simai).get(prepared.slot);
      check(actual && expected && identical(encodeLogic(parseBody(actual)).bytes, encodeLogic(parseBody(expected)).bytes),
        "Wrong local chart");
      const audio = archive.find(sound), image = archive.find(cover);
      check([audio, image].every(path => path.slice(0, path.lastIndexOf("/") + 1) === dir), "Different song folders");
      return { audio: await archive.read(audio), image: await archive.read(image, 16 * 1024 * 1024) };
    });
  }
  const audio = files.find(file => /\.(mp3|ogg|wav)$/i.test(file.name));
  const image = files.find(file => /\.(png|jpe?g)$/i.test(file.name));
  check(files.length === 2 && audio && image && audio.size < 64 * 1024 * 1024 &&
    image.size < 16 * 1024 * 1024, "Choose an audio file and a cover");
  return { audio, image };
}

async function verifyMedia(audio: Blob, image: Blob) {
  const head = new Uint8Array(await audio.slice(0, 12).arrayBuffer());
  const prefix = (bytes: Uint8Array, chars: string) => [...chars].every((c, i) => c.charCodeAt(0) === bytes[i]);
  const art = new Uint8Array(await image.slice(0, 8).arrayBuffer());
  check(head.length === 12 && (prefix(head, "ID3") || (head[0] === 255 && (head[1] & 224) === 224) ||
    prefix(head, "OggS") || (prefix(head, "RIFF") && prefix(head.slice(8), "WAVE"))), "Invalid local audio");
  check(prefix(art, "\x89PNG\r\n\x1a\n") || prefix(art, "\xff\xd8\xff"), "Invalid local image");
}

export async function buildCollection(prepared: PreparedLevel, template: Blob, media: File[], credit: string) {
  const files = new Map<string, Blob>();
  const engine = await loadTemplate(template, prepared.inputs, files);
  const { audio, image } = await localMedia(media, prepared).then(async assets => {
    await verifyMedia(assets.audio, assets.image);
    return assets;
  }).catch(cause => { throw new Error("Invalid local media", { cause }); });
  async function add(blob: Blob) {
    const resource = await identify(blob);
    files.set(resource.url.slice(1), blob);
    return resource;
  }
  function put(path: string, value: unknown) {
    files.set(`sonolus/${path}`, new Blob([JSON.stringify(value)]));
  }
  const { name, title, slot, id, rating, artist, author, levelName, json, data } = prepared;
  const level = {
    name, title, rating, artists: artist, author, version: 1, engine,
    tags: [{ title: `${["", "Easy", "Basic", "Advanced", "Expert", "Master", "Re:Master", "Utage"][slot]} ${levelName}` }],
    useSkin: { useDefault: true }, useBackground: { useDefault: true },
    useEffect: { useDefault: true }, useParticle: { useDefault: true },
    cover: await add(image), bgm: await add(audio), data: await add(data),
  };
  put("package", { shouldUpdate: false });
  put("info", {
    title: `${title} · ${levelName}`, description: credit, buttons: [{ type: "level" }],
    configuration: { options: [] },
  });
  const sections = {
    posts: [], playlists: [], levels: [level], replays: [],
    skins: [engine.skin], backgrounds: [engine.background], effects: [engine.effect],
    particles: [engine.particle], engines: [engine],
  };
  for (const [path, items] of Object.entries(sections)) {
    put(`${path}/info`, { sections: [] });
    put(`${path}/list`, { pageCount: 1, items });
  }
  // LevelData numbers are finite-precision. Keep exact ratios and the
  // original attribution outside the player's data, without shipping P0.
  files.set(`inote/${json.filename}`, json.blob);
  files.set("inote/maidata.txt", new Blob([prepared.simai]));
  const blob = await buildArchiveBlob(Array.from(files, ([name, blob]) => ({ name, blob })), "zip",
    undefined, undefined, new Date(2000, 0, 1), { useDisk: false });
  return { blob, filename: `${id}_${slot}.scp` };
}

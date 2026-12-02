import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publicCasKey, publicCasUrl, type PublicCasStore } from "../../src/server/storage/public-cas";
import { restorePublicCasBundle, validPublicCasEntry } from "./public-cas-bundle";

test("CAS backup restores only objects referenced after journal replay", async () => {
  const make = (content: string) => {
    const sha256 = createHash("sha256").update(content).digest("hex");
    const mime = "text/plain";
    return { content, size: content.length, sha256, mime, key: publicCasKey(sha256, mime) };
  };
  const active = make("active"), withdrawn = make("withdrawn");
  const directory = await mkdtemp(join(tmpdir(), "restore-cas-test-"));
  const uploaded = new Map<string, Awaited<ReturnType<PublicCasStore["put"]>>>();
  const store: PublicCasStore = {
    async head({ key }) { return uploaded.get(key) ?? null; },
    async put({ body, mime, sha256 }) {
      expect(await body.text()).toBe(active.content);
      const key = publicCasKey(sha256, mime);
      const result = { key, sha256, size: body.size, mime, url: publicCasUrl(key) };
      uploaded.set(key, result);
      return result;
    },
    async get() { throw Error("Unexpected GET"); },
    async remove() { throw Error("Unexpected DELETE"); },
  };
  try {
    const objects = join(directory, "public-cas");
    await mkdir(objects);
    for (const entry of [active, withdrawn]) await writeFile(join(objects, entry.key), entry.content);
    expect(validPublicCasEntry(active)).toBe(true);
    expect(validPublicCasEntry({ ...active, key: "../withdrawn" })).toBe(false);
    await expect(restorePublicCasBundle(store, [active], [withdrawn], directory))
      .rejects.toThrow("STORAGE_PUBLIC_CAS_BACKUP_MISSING");
    await restorePublicCasBundle(store, [active], [active, withdrawn], directory);
    expect([...uploaded.keys()]).toEqual([active.key]);
    await restorePublicCasBundle(store, [active], [], directory);
    expect([...uploaded.keys()]).toEqual([active.key]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

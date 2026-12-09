import { expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publicCasKey, publicCasSourceKey, publicCasUrl, type PublicCasStore } from "../../src/server/storage/public-cas";
import { openPublicCasBackup, restorePublicCasBundle, validPublicCasEntry } from "./public-cas-bundle";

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
    async put({ body, mime, sha256, sourcePath }) {
      expect(await body.text()).toBe(active.content);
      const key = sourcePath === undefined ? publicCasKey(sha256, mime) : publicCasSourceKey(sha256, sourcePath);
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

test("CAS backup validates the exact digest and source suffix against the saved base MIME", () => {
  const sha256 = "a".repeat(64);
  for (const [suffix, mime] of [
    ["jpeg", "image/jpeg"], ["txt", "text/plain; charset=utf-8"], ["bin", "application/octet-stream"],
    ["7", "application/octet-stream"], ["abcdefghijklmnop", "application/octet-stream"],
    ["html", "application/octet-stream"],
  ]) {
    const entry = { key: `${sha256}.${suffix}`, sha256, mime, size: 1 };
    expect(validPublicCasEntry(entry), suffix).toBe(true);
    expect(validPublicCasEntry({ ...entry, sha256: "b".repeat(64) }), suffix).toBe(false);
    expect(validPublicCasEntry({ ...entry, mime: "text/html" }), suffix).toBe(false);
    for (const size of [0, -1, 1.5, 128 * 1024 * 1024 + 1])
      expect(validPublicCasEntry({ ...entry, size }), `${suffix}:${size}`).toBe(false);
  }
  for (const suffix of ["", "a".repeat(17), "JPG", "x-y", "x_y", "é", "txt/other", "txt?x=1", "txt\n"]) {
    expect(validPublicCasEntry({ key: `${sha256}.${suffix}`, sha256, mime: "application/octet-stream", size: 1 }), suffix).toBe(false);
  }
});

test("CAS public backup accepts source suffixes without weakening response MIME checks", async () => {
  const sha256 = "c".repeat(64), signal = AbortSignal.timeout(5_000);
  const fetcher = spyOn(globalThis, "fetch");
  try {
    for (const [suffix, mime] of [["jpeg", "image/jpeg"], ["customsource", "application/octet-stream"], ["txt", "text/plain; charset=utf-8"]]) {
      fetcher.mockResolvedValueOnce(new Response("source", { headers: { "content-type": mime } }));
      const entry = { key: `${sha256}.${suffix}`, sha256, size: 6 };
      const opened = await openPublicCasBackup(entry, signal);
      expect(await new Response(opened.body).text()).toBe("source");
      expect(opened.mime).toBe(mime.split(";", 1)[0]);
      expect(fetcher).toHaveBeenLastCalledWith(publicCasUrl(entry.key), { credentials: "omit", redirect: "error", signal });
    }
    fetcher.mockResolvedValueOnce(new Response("unsafe", { headers: { "content-type": "text/html" } }));
    await expect(openPublicCasBackup({ key: `${sha256}.html`, sha256, size: 6 }, signal))
      .rejects.toThrow("STORAGE_PUBLIC_CAS_MISMATCH");
  } finally {
    fetcher.mockRestore();
  }
});

test("CAS restore preserves alias, unknown and legacy source keys rather than canonicalizing their MIME", async () => {
  const content = "source", sha256 = createHash("sha256").update(content).digest("hex");
  const entries = [
    { key: `${sha256}.jpeg`, mime: "image/jpeg" },
    { key: `${sha256}.sourceextension`, mime: "application/octet-stream" },
    { key: `${sha256}.7`, mime: "application/octet-stream" },
    { key: `${sha256}.bin`, mime: "application/octet-stream" },
    { key: `${sha256}.txt`, mime: "text/plain; charset=utf-8" },
  ].map(entry => ({ ...entry, sha256, size: content.length }));
  const directory = await mkdtemp(join(tmpdir(), "restore-cas-suffix-test-"));
  const uploaded = new Map<string, Awaited<ReturnType<PublicCasStore["put"]>>>();
  const sourcePaths: Array<string | undefined> = [];
  const store: PublicCasStore = {
    async head({ key }) { return uploaded.get(key) ?? null; },
    async put({ body, mime, sha256, sourcePath }) {
      expect(await body.text()).toBe(content);
      sourcePaths.push(sourcePath);
      const key = sourcePath === undefined ? publicCasKey(sha256, mime) : publicCasSourceKey(sha256, sourcePath);
      const result = { key, sha256, size: body.size, mime, url: publicCasUrl(key) };
      uploaded.set(key, result);
      return result;
    },
    async get() { throw Error("Unexpected GET"); },
    async remove() { throw Error("Unexpected DELETE"); },
  };
  try {
    await mkdir(join(directory, "public-cas"));
    for (const entry of entries) await writeFile(join(directory, "public-cas", entry.key), content);
    await restorePublicCasBundle(store, entries, entries, directory);
    expect([...uploaded.keys()]).toEqual(entries.map(entry => entry.key));
    expect(sourcePaths).toEqual(entries.map(entry => entry.key));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

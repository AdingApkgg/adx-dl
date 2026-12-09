import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { isNestedChartArchive } from "@/shared/chart-archive";
import type { ChartAssetRole } from "@/shared/charts";
import { publicCasKey, publicCasSourceKey, publicCasSourceMime, publicCasUrl, type PublicCasStore } from "../storage/public-cas";
import { StorageUnavailableError } from "../storage/errors";
import { ChartImportError } from "./errors";
import { assertNoOfficialChartNotation } from "./official-chart-policy";
import { chartEntryStagingPath, inspectLooseChartPackage } from "./package-validation";

const hashPattern = /^[a-f0-9]{64}$/u;
const emptySha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export type CasChartFile = { path: string; size: number; sha256: string; key: string | null };
export type CasChartAsset = { role: ChartAssetRole; size: number; sha256: string; key: string; mime: string };
export type CasChartManifest = {
  format: 1;
  sourceSize: number;
  sourceKind?: "loose";
  archiveSha256: string;
  files: CasChartFile[];
  preview: CasChartAsset[];
};

function validPath(path: string) {
  return Buffer.byteLength(path, "utf8") <= 240 && !/^[a-z]:|[\\\p{Cc}]/iu.test(path)
    && path === path.normalize("NFC") && path.split("/").length <= 8
    && path.split("/").every(part => part && part !== "." && part !== "..");
}

export function verifiedCasManifest(manifest: CasChartManifest): CasChartManifest {
  try {
    if (manifest.format !== 1 || !Number.isSafeInteger(manifest.sourceSize) || manifest.sourceSize < 1
      || (manifest.sourceKind !== undefined && manifest.sourceKind !== "loose")
      || manifest.sourceSize > (manifest.sourceKind === "loose" ? 128 : 64) * 1024 * 1024
      || !hashPattern.test(manifest.archiveSha256)
      || !manifest.files.length || manifest.files.length > 128
      || new Set(manifest.files.map(file => file.path.toLowerCase())).size !== manifest.files.length
      || manifest.files.some(file => !validPath(file.path) || !hashPattern.test(file.sha256)
        || !Number.isSafeInteger(file.size) || file.size < 0
        || (file.size === 0 ? file.key !== null || file.sha256 !== emptySha256
          : !file.key || !publicCasUrl(file.key) || !file.key.startsWith(`${file.sha256}.`)))
      || manifest.files.reduce((sum, file) => sum + file.size, 0) > 128 * 1024 * 1024
      || (manifest.sourceKind === "loose" && manifest.sourceSize !== manifest.files.reduce((sum, file) => sum + file.size, 0))
      || !manifest.preview.some(asset => asset.role === "maidata")
      || new Set(manifest.preview.map(asset => asset.role)).size !== manifest.preview.length
      || manifest.preview.some(asset => !["maidata", "audio", "cover"].includes(asset.role)
        || !Number.isSafeInteger(asset.size) || asset.size < 1
        || asset.key !== publicCasKey(asset.sha256, asset.mime))) throw new Error("Invalid CAS manifest");
    return manifest;
  } catch {
    throw new StorageUnavailableError();
  }
}

export function chartCasUrls(manifest: CasChartManifest) {
  return verifiedCasManifest(manifest).files.map(({ path, size, sha256, key }) => ({
    path, size, sha256, url: key ? publicCasUrl(key) : null,
  }));
}

export async function sha256Blob(blob: Blob, signal?: AbortSignal) {
  const hash = createHash("sha256");
  for await (const bytes of blob.stream()) {
    signal?.throwIfAborted();
    hash.update(bytes);
  }
  return hash.digest("hex");
}

async function rejectNestedArchive(path: string, file: Blob) {
  if (isNestedChartArchive(path, new Uint8Array(await file.slice(0, 512).arrayBuffer())))
    throw new ChartImportError("CHART_ARCHIVE_UNSUPPORTED");
}

/** All format and archive checks finish before a public B2 PUT. The spool is local and short-lived. */
export async function stageCasChart(input: {
  archivePath: string;
  directory: string;
  archiveSha256: string;
  sourceSize: number;
  store: PublicCasStore;
  allowDigests: (digests: string[]) => Promise<void>;
  signal?: AbortSignal;
}) {
  const directory = await mkdtemp(join(input.directory, "scattered-"));
  try {
    return await persistLooseChart(input, directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function persistLooseChart(input: Parameters<typeof stageCasChart>[0], directory: string) {
  const { store, signal } = input;
  return inspectLooseChartPackage(input.archivePath, directory, async (summary, assets, entries) => {
    const maidata = assets.find(asset => asset.role === "maidata");
    if (!maidata) throw new StorageUnavailableError();
    assertNoOfficialChartNotation(await readFile(maidata.inputPath, { signal }));
    const data = entries.map((entry, index) => ({
      entry,
      body: Bun.file(chartEntryStagingPath(directory, index)),
    }));
    for (const { entry, body } of data) await rejectNestedArchive(entry.path, body);
    const preview = await Promise.all(assets.map(async asset => {
      const body = Bun.file(asset.inputPath);
      return { asset, body, sha256: await sha256Blob(body, signal) };
    }));
    await input.allowDigests([input.archiveSha256, ...entries.map(entry => entry.sha256), ...preview.map(asset => asset.sha256)]);
    const files: CasChartFile[] = [];
    const outputs: CasChartAsset[] = [];
    const objects = new Map<string, Awaited<ReturnType<PublicCasStore["put"]>>>();
    async function persist(body: Blob, sha256: string, mime: string, sourcePath?: string) {
      const key = sourcePath === undefined ? publicCasKey(sha256, mime) : publicCasSourceKey(sha256, sourcePath);
      const saved = objects.get(key) ?? await store.put({ body, sha256, mime, signal, sourcePath });
      if (saved.key !== key || saved.sha256 !== sha256 || saved.size !== body.size)
        throw new StorageUnavailableError();
      objects.set(key, saved);
      return saved.key;
    }
    for (const { entry, body } of data) {
      const mime = publicCasSourceMime(entry.path);
      files.push({ ...entry, key: entry.size ? await persist(body, entry.sha256, mime, entry.path) : null });
    }
    for (const { asset, body, sha256 } of preview) {
      outputs.push({ role: asset.role, mime: asset.mime, size: body.size, sha256,
        key: await persist(body, sha256, asset.mime) });
    }
    const manifest = verifiedCasManifest({
      format: 1, sourceSize: input.sourceSize, archiveSha256: input.archiveSha256, files, preview: outputs,
    });
    return { summary, manifest };
  }, signal);
}

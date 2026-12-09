import {z} from "zod";
import {libraryPublicId} from "./library";
export const DOWNLOAD_BATCH_LIMIT=50,DOWNLOAD_CACHE_BYTES=128*1024*1024,DOWNLOAD_PENDING_LIMIT=8,DOWNLOAD_HISTORY_LIMIT=8,DOWNLOAD_TTL_MS=24*60*60*1000;
export const downloadPlanInput=z.object({publicIds:z.array(libraryPublicId).min(1).max(DOWNLOAD_BATCH_LIMIT).refine(ids=>new Set(ids).size===ids.length)}).strict();
export const PUBLIC_B2_DOWNLOAD_ORIGIN = "https://adxc-s3.saop.cc";
export function publicB2ZipUrl(sha256: string) {
  return `${PUBLIC_B2_DOWNLOAD_ORIGIN}/${sha256}.zip`;
}
// Known media suffixes; source objects may use any syntactically safe suffix.
export const PUBLIC_B2_FILE_EXTENSIONS = ["txt", "mp3", "ogg", "opus", "wav", "aac", "m4a", "flac", "mp4", "webm", "mkv", "mov", "jpg", "jpeg", "png", "webp", "avif", "gif", "json", "bin"] as const;
export type PublicB2FileExtension = string;
export function publicB2FileExtension(key: string): string | null {
  const match = /^[a-f0-9]{64}\.([a-z0-9]{1,16})$/u.exec(key);
  return match?.[0] === key ? match[1] : null;
}
export function publicB2FileUrl(sha256: string, extension: PublicB2FileExtension) {
  const key = `${sha256}.${extension}`;
  if (publicB2FileExtension(key) === null) throw new TypeError("Invalid public CAS key");
  return `${PUBLIC_B2_DOWNLOAD_ORIGIN}/${key}`;
}
const emptySha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const encoder = new TextEncoder();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const chartPath = z.string().refine(path => {
  const parts = path.split("/");
  return path === path.normalize("NFC") && encoder.encode(path).length <= 240 &&
    !/^[a-z]:/i.test(path) && !/[\\\p{Cc}]/u.test(path) && parts.length <= 8 &&
    parts.every(part => part && part !== "." && part !== "..");
});
export const downloadPlanFile = z.object({
  path: chartPath,
  size: z.number().int().min(0).max(DOWNLOAD_CACHE_BYTES),
  sha256: digest,
  url: z.string().nullable(),
}).strict().refine(file => {
  if (file.size === 0) return file.url === null && file.sha256 === emptySha256;
  const extension = publicB2FileExtension(file.url?.slice(PUBLIC_B2_DOWNLOAD_ORIGIN.length + 1) ?? "");
  return extension !== null && file.url === `${PUBLIC_B2_DOWNLOAD_ORIGIN}/${file.sha256}.${extension}`;
});
export type DownloadPlanFile = z.infer<typeof downloadPlanFile>;
const downloadManifest = z.array(downloadPlanFile).min(1).max(128).refine(files => {
  const paths = new Set(files.map(file => file.path.toLowerCase()));
  if (paths.size !== files.length || files.reduce((total, file) => total + file.size, 0) > DOWNLOAD_CACHE_BYTES) return false;
  const sizes = new Map<string, number>();
  for (const { sha256, size } of files) {
    if (sizes.has(sha256) && sizes.get(sha256) !== size) return false;
    sizes.set(sha256, size);
  }
  return [...paths].every(path => {
    let slash = path.indexOf("/");
    while (slash >= 0) {
      if (paths.has(path.slice(0, slash))) return false;
      slash = path.indexOf("/", slash + 1);
    }
    return true;
  });
});
export const downloadPlanItem=z.object({publicId:libraryPublicId,versionId:z.string().uuid(),size:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),sha256:digest,url:z.string(),cdnUrl:z.string().optional(),files:downloadManifest.optional()}).strict().refine(i=>
  i.url===`/api/v1/charts/${i.publicId}/download?expectedVersion=${i.versionId}` &&
  (i.cdnUrl===undefined || (i.files===undefined && i.cdnUrl===publicB2ZipUrl(i.sha256))),
);
export type DownloadPlanItem=z.infer<typeof downloadPlanItem>;
export function downloadTransferSize(item: DownloadPlanItem) {
  return item.files?.reduce((total, file) => total + file.size, 0) ?? item.size;
}
export function downloadArchiveSize(item: DownloadPlanItem) {
  // STORE ZIP uses one local and one central header per UTF-8 filename, with no extras.
  return item.files?.reduce((total, file) => total + file.size + 76 + 2 * encoder.encode(file.path).length, 22) ?? item.size;
}
export function downloadManifestIdentity(files: DownloadPlanFile[]) {
  return JSON.stringify(files.map(({ path, size, sha256, url }) => [path, size, sha256, url]));
}
export type DownloadPlan={items:DownloadPlanItem[];totalBytes:number};
export type DownloadItemStatus="queued"|"fetching"|"paused"|"ready"|"save_requested"|"written"|"changed"|"unavailable"|"failed"|"cancelled";
export type DownloadItem=DownloadPlanItem&{status:DownloadItemStatus;received:number;failure?:string};

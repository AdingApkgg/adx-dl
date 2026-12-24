import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { StorageError } from "../server/storage/errors";
import { withNativeSlot } from "./native-slot";

export const CHILD_ERRORS = [
  "IMAGE_INVALID",
  "IMAGE_TOO_LARGE",
  "ANIMATED_IMAGE_NOT_ALLOWED",
  "TYPE_NOT_ALLOWED",
  "FILE_TOO_LARGE",
] as const;

type AvatarOutput<Mime extends string> = {
  hash: string;
  size: number;
  width: 512;
  height: 512;
  mime: Mime;
};

async function readAvatarOutput<Mime extends string>(path: string, mime: Mime): Promise<AvatarOutput<Mime>> {
  const size = (await stat(path)).size;
  if (size < 1 || size > 524288) throw new StorageError(400, "IMAGE_TOO_LARGE");
  const hash = createHash("sha256");
  for await (const bytes of Bun.file(path).stream()) hash.update(bytes);
  return { hash: hash.digest("hex"), size, width: 512, height: 512, mime };
}

/** Capacity is held until the isolated decoder has actually exited. */
async function runAvatarChild<T>(
  inputPath: string,
  outputs: string[],
  readOutputs: () => Promise<T>,
  signal?: AbortSignal,
  onChildState?: (state: "started" | "reaped") => void,
  runtime: "current" | "legacy" = "current",
): Promise<T> {
  return withNativeSlot(async (signal) => {
    let success = false;
    let timedOut = false;
    let child: ReturnType<typeof Bun.spawn> | undefined;
    const kill = () => child?.kill("SIGKILL");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const source = join(process.cwd(), "src/media-worker/image-child.ts");
      const entry = existsSync(source) ? source : fileURLToPath(new URL("./image-child.ts", import.meta.url));
      const preload = runtime === "legacy" ? ["--preload", join(dirname(entry), "legacy-sharp.ts")] : [];
      child = Bun.spawn({
        cmd: [process.execPath, ...preload, entry, inputPath, ...outputs],
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
      });
      onChildState?.("started");
      timer = setTimeout(() => {
        timedOut = true;
        kill();
      }, 30_000);
      signal.addEventListener("abort", kill, { once: true });
      if (signal.aborted) kill();
      const code = await child.exited;
      onChildState?.("reaped");
      signal.throwIfAborted();
      if (timedOut) throw new StorageError(503, "PROCESSING_FAILED");
      if (code !== 0)
        throw new StorageError(
          code >= 20 && code < 25 ? 400 : 503,
          CHILD_ERRORS[code - 20] ?? "PROCESSING_FAILED",
        );
      const result = await readOutputs();
      success = true;
      return result;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", kill);
      if (child && child.exitCode === null) {
        kill();
        await child.exited;
      }
      if (!success) await Promise.all(outputs.map((path) => rm(path, { force: true })));
    }
  }, signal);
}

export async function processAvatar(
  inputPath: string,
  outputPath: string,
  signal?: AbortSignal,
  onChildState?: (state: "started" | "reaped") => void,
  runtime: "current" | "legacy" = "current",
): Promise<AvatarOutput<"image/jpeg">> {
  return runAvatarChild(inputPath, [outputPath], () => readAvatarOutput(outputPath, "image/jpeg"), signal, onChildState, runtime);
}

export async function processCompactAvatar(
  inputPath: string,
  webpPath: string,
  avifPath: string,
  signal?: AbortSignal,
): Promise<[AvatarOutput<"image/webp">, AvatarOutput<"image/avif">]> {
  return runAvatarChild(inputPath, [webpPath, avifPath], () => Promise.all([
    readAvatarOutput(webpPath, "image/webp"),
    readAvatarOutput(avifPath, "image/avif"),
  ]), signal);
}

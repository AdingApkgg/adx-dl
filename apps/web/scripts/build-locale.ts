import { spawn } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, rename, rm, rmdir, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { getDeploymentLocale } from "../src/lib/i18n";
import { prepareStaticPages } from "./static-pages";

export async function stageLocaleProject(appDir: string, stage: string) {
  const prefixedTree = join(appDir, "src", "app", "[locale]");
  const staticRoutes = join(appDir, "src", "app", "(default)");
  const legacyDomain = join(appDir, "public", "CNAME");
  await mkdir(stage, { recursive: true });
  for (const entry of ["package.json", "next.config.ts", "postcss.config.mjs", "tsconfig.json", "content"]) {
    await cp(join(appDir, entry), join(stage, entry), { recursive: true });
  }
  await cp(join(appDir, "src"), join(stage, "src"), {
    recursive: true,
    // The complete page is already available in a static export. Streaming
    // route skeletons would flash one or more placeholders until React runs.
    filter: (file) => file !== prefixedTree
      && !(file.startsWith(staticRoutes) && basename(file) === "loading.tsx")
      && !/\.test\.[cm]?[jt]sx?$/.test(basename(file)),
  });
  await cp(join(appDir, "public"), join(stage, "public"), {
    recursive: true,
    // The legacy site owns this domain. Each Pages repository owns its configuration.
    filter: (file) => file !== legacyDomain,
  });
  await symlink(join(appDir, "node_modules"), join(stage, "node_modules"), "dir");
}

export async function buildLocale(appDir: string, value: string | undefined) {
  const locale = getDeploymentLocale(value ?? "");
  if (!locale) throw new Error("NEXT_PUBLIC_INOTE_LOCALE is required for build:locale");

  const output = join(appDir, "out");
  const existing = await lstat(output).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing) throw new Error(`${output} already exists; move it before running build:locale`);

  // A sibling app keeps ../../data, workspace package resolution and the
  // Turbopack root the same. Next only sees the selected src/app tree and can
  // replace its own build files without touching any existing local build.
  const stage = await mkdtemp(join(dirname(appDir), ".inote-locale-"));
  try {
    await stageLocaleProject(appDir, stage);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, ["run", "build"], {
        cwd: stage,
        env: { ...process.env, NEXT_PUBLIC_INOTE_LOCALE: locale, NEXT_TELEMETRY_DISABLED: "1" },
        stdio: "inherit",
      });
      child.once("error", reject);
      child.once("close", (code, signal) => {
        if (code === 0) resolve();
        else reject(new Error(`Next build failed for ${locale} (${signal ?? code})`));
      });
    });
    const artifact = join(stage, "out");
    await prepareStaticPages(artifact, locale);
    await writeFile(join(artifact, ".nojekyll"), "");
    // Claim the destination atomically. Even an empty directory created by
    // another build since the preflight must not be replaced.
    await mkdir(output);
    try {
      await rename(artifact, output);
    } catch (error) {
      // Only remove the empty directory this invocation just created.
      await rmdir(output).catch(() => {});
      throw error;
    }
    return output;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const output = await buildLocale(join(import.meta.dirname, ".."), process.env.NEXT_PUBLIC_INOTE_LOCALE);
  console.log(`Exported ${process.env.NEXT_PUBLIC_INOTE_LOCALE} to ${output}`);
}

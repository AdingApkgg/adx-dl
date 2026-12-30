import { readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { buildChartShards } from "./src/lib/chart-shards/build";
import { buildOfflineReader } from "./src/lib/chart-shards/build-reader";

// Monorepo root is two levels up from apps/web (used as the Turbopack root).
const rootDir = path.resolve(process.cwd(), "..", "..");

const nextConfig: NextConfig = {
  output: "export",
  // Client-side navigations (the normal case — RSC payloads ship in the static
  // export) animate via React's <ViewTransition>; see PageTransition in
  // src/app/page-transition.tsx. Hard loads use @view-transition in globals.css.
  // Since Next 16.3 the App Router enables view transitions with no config, so
  // the old `experimental.viewTransition` flag is gone.
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  images: {
    unoptimized: true,
  },
  // These workspace packages ship raw TypeScript and share the app build.
  transpilePackages: ["@lxns-network/maimai-chart-engine", "@astrodx/ui", "@astrodx/content-schema"],
  turbopack: {
    root: rootDir,
  },
};

export default function config(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER && phase !== PHASE_PRODUCTION_BUILD) return nextConfig;
  const wasm = readFileSync(path.join(process.cwd(), "src/lib/chart-export/p0.wasm"));
  const index = buildChartShards(path.join(rootDir, "data/chart-logic"), path.join(process.cwd(), "public"), wasm);
  return { ...nextConfig, env: {
    NEXT_PUBLIC_INOTE_MA2_READER: buildOfflineReader(process.cwd()),
    INOTE_CHART_SHARDS: JSON.stringify(index),
    INOTE_P0_WASM: wasm.toString("base64"),
  } };
}

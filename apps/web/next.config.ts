import path from "node:path";
import type { NextConfig } from "next";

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

export default nextConfig;

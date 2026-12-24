// Loaded only via --preload in a restore subprocess. Keep both native libraries
// out of the same process and the source-hashed importers byte-for-byte intact.
import { plugin } from "bun";
import { LEGACY_SHARP_VERSION, LEGACY_VIPS_VERSION } from "../server/charts/recipe";

plugin({
  name: "legacy-sharp",
  setup(build) {
    const path = require.resolve("sharp-legacy");
    build.onResolve({ filter: /^sharp$/ }, () => ({ path }));
  },
});
const { default: sharp } = await import("sharp");
if (sharp.versions.sharp !== LEGACY_SHARP_VERSION || sharp.versions.vips !== LEGACY_VIPS_VERSION)
  throw new Error("Legacy native recipe mismatch");

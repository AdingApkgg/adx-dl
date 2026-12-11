import { getRootRouteLocale } from "@/app/root-route-locale";
import { buildWebManifest } from "@/lib/web-manifest";

// Install manifest at the domain root, in the root tree's locale.
export const dynamic = "force-static";

export function GET() {
  return Response.json(buildWebManifest(getRootRouteLocale()), {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
  });
}

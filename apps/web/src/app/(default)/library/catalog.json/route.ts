import { readCatalogEntries } from "@/lib/catalog";
import { buildLibraryCatalog } from "@/lib/chart-library/catalog";

export const dynamic = "force-static";

export async function GET() {
  return Response.json(buildLibraryCatalog(await readCatalogEntries()));
}

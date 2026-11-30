import { localChartAssetUrl, type CatalogCardEntry, type CatalogEntry } from "@/lib/catalog-shared";

export type LibraryChartMetadata = Pick<CatalogCardEntry,
  "title" | "title_en" | "artist" | "artist_en" | "category" | "subcategory" |
  "version" | "cabinet" | "media" | "difficulties"
> & { href: string };

export type LibraryCatalog = Record<string, LibraryChartMetadata>;

export function buildLibraryCatalog(entries: readonly CatalogEntry[]): LibraryCatalog {
  return Object.fromEntries(entries.map((entry) => {
    const asset = localChartAssetUrl(entry, "maidata.txt");
    return [asset, {
      href: asset.replace(/^\/adxcs\//, "/charts/").replace(/\/maidata\.txt$/, ""),
      title: entry.title,
      ...(entry.title_en ? { title_en: entry.title_en } : {}),
      artist: entry.artist,
      ...(entry.artist_en ? { artist_en: entry.artist_en } : {}),
      category: entry.category,
      subcategory: entry.subcategory,
      version: entry.version,
      cabinet: entry.cabinet,
      media: {
        cover_url: entry.media.cover_url,
        cover_avif: entry.media.cover_avif,
        cover_webp: entry.media.cover_webp,
      },
      difficulties: entry.difficulties.map(({ slot, name, level, designer }) => ({ slot, name, level, designer })),
    }];
  }));
}

export const COUNTRY_REGION_MAX = 64;

const FORBIDDEN = /[\p{Cc}\u200B\u202A-\u202E\u2066-\u2069\uFEFF]/gu;

export function parseCountryRegion(raw: string): string | null {
  const value = raw.replace(/\s+/gu, " ").replace(FORBIDDEN, "").trim();
  return Array.from(value).length <= COUNTRY_REGION_MAX ? value : null;
}

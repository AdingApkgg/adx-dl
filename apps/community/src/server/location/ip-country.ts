import { isIP } from "node:net";
import { join } from "node:path";
import {
  IPv4,
  IPv6,
  loadHeaderFromFile,
  loadVectorIndexFromFile,
  newWithVectorIndex,
  parseIP,
  type Searcher,
  type Version,
  versionFromHeader,
} from "ip2region.js";

export type IpCountryLookup = (ip: string) => Promise<string | null>;
const RETRY_INTERVAL_MS = 60_000;

export function countryFromXdbRegion(region: string): string | null {
  const code = region.split("|")[4]?.trim().toUpperCase();
  return code && /^[A-Z]{2}$/u.test(code) && code !== "ZZ" && code !== "XX" ? code : null;
}

function parseAddress(value: string) {
  // Hono normally gets a bare address. Node can give an IPv4-mapped address with a dotted suffix.
  if (!isIP(value)) return null;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/iu.exec(value);
  if (mapped?.[1]) return parseIP(mapped[1]);
  // URL normalization also handles dotted tails in otherwise valid IPv6 addresses.
  const normalized = value.includes(":") && value.includes(".")
    ? new URL(`http://[${value}]`).hostname.slice(1, -1)
    : value;
  const parsed = parseIP(normalized);
  return parsed.length === 16 && parsed.readBigUInt64BE() === 0n && parsed.readUInt32BE(8) === 0xffff
    ? parsed.subarray(12) : parsed;
}

type Database = { version: Version; file: string; retryAfter: number; searcher?: Searcher };

export function createIpCountryLookup(directory = join(process.cwd(), "ip-location-data")): IpCountryLookup {
  const ipv4: Database = { version: IPv4, file: join(directory, "ip2region_v4.xdb"), retryAfter: 0 };
  const ipv6: Database = { version: IPv6, file: join(directory, "ip2region_v6.xdb"), retryAfter: 0 };

  return async (ip) => {
    let address: Buffer | null;
    try {
      address = parseAddress(ip);
    } catch {
      return null;
    }
    if (!address) return null;

    const database = address.length === 4 ? ipv4 : ipv6;
    if (performance.now() < database.retryAfter) return null;
    try {
      if (!database.searcher) {
        const header = loadHeaderFromFile(database.file);
        if (versionFromHeader(header)?.id !== database.version.id || header.runtimePtrBytes > 4) {
          database.retryAfter = performance.now() + RETRY_INTERVAL_MS;
          return null;
        }
        // Keep only the 512 KiB index for each family; records are read from the local file.
        database.searcher = newWithVectorIndex(database.version, database.file, loadVectorIndexFromFile(database.file));
      }
      // The published binding types say string, but its implementation returns a Promise.
      return countryFromXdbRegion(await database.searcher.search(address));
    } catch {
      const searcher = database.searcher;
      database.searcher = undefined;
      database.retryAfter = performance.now() + RETRY_INTERVAL_MS;
      searcher?.close();
      return null;
    }
  };
}

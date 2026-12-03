import Bowser from "bowser";

export type DeviceNames = { browser: string | null; os: string | null };

// Bound the parser's regular expressions for both current and historical user agents.
const parseLimit = 1024;

export function parseDeviceNames(
  userAgent: string | null | undefined,
  { knownBrowserOnly = false }: { knownBrowserOnly?: boolean } = {},
): DeviceNames {
  const parsed = userAgent ? Bowser.parse(userAgent.slice(0, parseLimit)) : null;
  const browser = parsed?.browser.name || null;
  // Bowser may use a substring of an unrecognized user agent as its fallback name.
  const unrecognized = knownBrowserOnly && browser !== null && !Object.values(Bowser.BROWSER_MAP).includes(browser);
  return { browser: unrecognized ? null : browser, os: parsed?.os.name || null };
}

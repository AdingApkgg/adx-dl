import {
  buildLanguageAlternatePaths,
  buildLocalePath,
  defaultLocale,
  getDeploymentLocale,
  getHtmlLang,
  locales,
  type Locale,
} from "./i18n";

export { getDeploymentLocale } from "./i18n";

const defaultSiteUrl = "https://adxdls.saop.cc";

function parseDeploymentOrigins(value: string | undefined): Readonly<Record<Locale, string>> {
  const message = "NEXT_PUBLIC_INOTE_SITE_URLS must contain distinct HTTPS origins for all nine locales";
  let input: unknown;
  try {
    input = JSON.parse(value ?? "null");
  } catch {
    throw new Error(message);
  }
  if (!input || typeof input !== "object" || Object.keys(input).length !== locales.length) {
    throw new Error(message);
  }
  const origins = new Map<Locale, string>();
  for (const locale of locales) {
    const origin = (input as Record<string, unknown>)[locale];
    try {
      if (typeof origin === "string") {
        const url = new URL(origin);
        if (url.protocol === "https:" && (origin === url.origin || origin === `${url.origin}/`)) {
          origins.set(locale, url.origin);
          continue;
        }
      }
    } catch {
      // Report the locale with the bad value, without echoing the config.
    }
    throw new Error(`${message} (invalid ${locale})`);
  }
  if (new Set(origins.values()).size !== origins.size) throw new Error(message);
  return Object.fromEntries(origins) as Record<Locale, string>;
}

const deploymentLocale = getDeploymentLocale();
const deploymentOrigins = deploymentLocale
  ? parseDeploymentOrigins(process.env.NEXT_PUBLIC_INOTE_SITE_URLS)
  : null;

export function resolveSiteUrl(rawSiteUrl?: string | null): string {
  if (deploymentLocale && deploymentOrigins) return deploymentOrigins[deploymentLocale];
  const trimmedSiteUrl = rawSiteUrl?.trim();

  if (!trimmedSiteUrl) {
    return defaultSiteUrl;
  }

  return trimmedSiteUrl;
}

export function buildLocaleNavigationHref(pathname: string, targetLocale: Locale): string {
  const path = buildLocalePath(pathname, targetLocale);
  return deploymentOrigins && targetLocale !== deploymentLocale
    ? `${deploymentOrigins[targetLocale]}${path}`
    : path;
}

/** Next resolves relative alternatives against metadataBase on the unified site. */
export function buildPublishedLanguageAlternates(pathname: string): Record<string, string> {
  if (!deploymentOrigins) return buildLanguageAlternatePaths(pathname);

  return Object.fromEntries([
    ["x-default", `${deploymentOrigins[defaultLocale]}${buildLocalePath(pathname, defaultLocale)}`],
    ...locales.map((locale) => [
      getHtmlLang(locale),
      `${deploymentOrigins[locale]}${buildLocalePath(pathname, locale)}`,
    ]),
  ]);
}

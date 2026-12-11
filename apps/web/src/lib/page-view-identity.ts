import { stripLocalePrefix } from "@/lib/i18n";

/** Keep the counter backend's existing site and page keys across all language hosts. */
export function buildPageViewReferer(pathname: string): string {
  return `https://adxdls.saop.cc${stripLocalePrefix(pathname.split(/[?#]/, 1)[0])}`;
}

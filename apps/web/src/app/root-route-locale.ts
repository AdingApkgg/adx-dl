import { defaultLocale, getDeploymentLocale } from "@/lib/i18n";

/** The root tree is Chinese on the unified site and host-localized on split sites. */
export function getRootRouteLocale() {
  return getDeploymentLocale() ?? defaultLocale;
}

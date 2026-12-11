"use client";

import * as React from "react";

import {
  readLocaleBannerDismissed,
  readPreferredLocale,
  storeLocaleBannerDismissed,
} from "@/app/locale-preference";
import { getBrowserLocale, type PrefixedLocale } from "@/lib/i18n";
import { buildLocaleNavigationHref } from "@/lib/site-url";

export type LocaleSuggestion = {
  target: PrefixedLocale;
  href: string;
  dismiss: () => void;
};

/**
 * Offers the same page in the visitor's preferred language. Only meaningful on
 * the zh (default) tree — the prefixed trees were an explicit choice — so the
 * caller passes `enabled` rather than calling this conditionally.
 */
export function useLocaleSuggestion(enabled: boolean): LocaleSuggestion | null {
  const [target, setTarget] = React.useState<PrefixedLocale | null>(null);
  const [href, setHref] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!enabled) return;
    if (readLocaleBannerDismissed()) return;
    const stored = readPreferredLocale();
    // An explicit zh pick wins over the browser language: stay quiet.
    if (stored === "zh") return;
    const language = navigator.languages?.[0] ?? navigator.language ?? "";
    const candidate = stored ?? getBrowserLocale(language);
    if (!candidate || candidate === "zh") return;
    const { pathname, search, hash } = window.location;
    // Intentional one-time sync from external systems (localStorage + URL)
    // after mount — SSR must render nothing to keep the static zh HTML clean.
    setHref(`${buildLocaleNavigationHref(pathname, candidate)}${search}${hash}`);
    setTarget(candidate);
  }, [enabled]);

  const dismiss = React.useCallback(() => {
    storeLocaleBannerDismissed();
    setTarget(null);
  }, []);

  if (!target || !href) return null;
  return { target, href, dismiss };
}

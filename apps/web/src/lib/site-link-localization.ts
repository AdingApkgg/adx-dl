import type { ContentLocale } from "@astrodx/content-schema";

import type { Locale } from "@/lib/i18n";

type AdditionalLinkLocale = Exclude<Locale, ContentLocale>;
type EditableLinkText = Record<ContentLocale, string>;
export type LocalizedLinkText = Record<Locale, string>;
export type LinkTextTranslation = Record<AdditionalLinkLocale, string>;
export type LinkNameTranslation = LinkTextTranslation | "en";
export type DescribedLinkTranslation = {
  name: LinkNameTranslation;
  description: LinkTextTranslation;
};

/**
 * Dash owns the three base locales, URL and order. The web overlays match the
 * exact URL, so reordering never moves translations to a different link. When
 * rewriting copy for a known URL, update its overlay too. New or changed URLs
 * use the edited English copy until translated. Brand/opaque names opt into the
 * same fallback with `"en"`. Only site copy is localized: an external platform
 * may not support the page locale, and its URL is never rewritten.
 */
export function localizeLinkText(
  base: EditableLinkText,
  translation: LinkNameTranslation = "en",
): LocalizedLinkText {
  if (translation !== "en") return { ...base, ...translation };
  return {
    ...base,
    zht: base.en,
    id: base.en,
    vi: base.en,
    ko: base.en,
    ms: base.en,
    fil: base.en,
  };
}

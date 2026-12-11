import type { Metadata } from "next";

import { NotFoundView } from "@/app/not-found-view";
import { RootLayoutShell } from "@/app/root-layout-shell";
import { defaultLocale, getDeploymentLocale, getDictionary, getHtmlLang } from "@/lib/i18n";

// Global 404: unmatched URLs across the whole app land here, and the static
// export writes this route out as `out/404.html` — the page GitHub Pages serves
// for every bad URL. The root layout is a pass-through (the html/body shells
// live in the route groups), so this page renders the full document itself via
// RootLayoutShell. Excluded from indexing: it is infrastructure, not content.
export const metadata: Metadata = {
  title: `404 · ${getDictionary(getDeploymentLocale()).siteName}`,
  robots: { index: false, follow: false },
};

export default function GlobalNotFound() {
  // The unified export shares this file across every URL prefix. A split
  // site instead knows the only correct locale before any JS runs.
  const deploymentLocale = getDeploymentLocale();
  const locale = deploymentLocale ?? defaultLocale;
  const deriveLocaleFromPath = deploymentLocale === null;
  return (
    <RootLayoutShell lang={getHtmlLang(locale)} locale={locale} deriveLocaleFromPath={deriveLocaleFromPath}>
      <NotFoundView locale={locale} deriveLocaleFromPath={deriveLocaleFromPath} />
    </RootLayoutShell>
  );
}

import type { Viewport } from "next";

import { PageTransition } from "@/app/page-transition";
import { BackToTop } from "@/components/site/back-to-top";
import { BrowserCompatibilityProvider } from "@/components/site/browser-compatibility-provider";
import { SiteBanners } from "@/components/site/banners/site-banners";
import { DownloadDock } from "@/components/site/downloads/download-dock";
import { MascotWidget } from "@/components/site/live2d/mascot-widget";
import { MusicPlayer } from "@/components/site/music-player/music-player";
import { PageViewsProvider } from "@/components/site/page-view-counter";
import { ServiceWorkerRetirement } from "@/components/site/service-worker-retirement";
import { AnalyticsPreferences } from "@/components/site/analytics-preferences";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { SWRProvider } from "@/components/site/swr-provider";
import { TapRipple } from "@astrodx/ui/components/tap-ripple";
import { ThemeProvider, themeBootScript } from "@astrodx/ui/theme";
import { TooltipProvider } from "@astrodx/ui/components/tooltip";
import { readCatalog, readVersionGroups } from "@/lib/catalog";
import { CHART_MEDIA_ORIGIN } from "@/lib/chart-media";
import { getDictionary, type Locale } from "@/lib/i18n";
import { musicTracksForVersion } from "@/lib/music-playlists";
import { compatibilityBootScript } from "@/lib/browser-compatibility-preference";
import { JavaScriptRequired } from "@/components/site/javascript-required";
import { navigationMotionBootScript } from "@/lib/navigation-motion";
import { canvasColors, initialCanvasScript } from "@/lib/initial-canvas";

type RootLayoutShellProps = Readonly<{
  children: React.ReactNode;
  lang: string;
  locale: Locale;
  /**
   * Only the exported 404 page sets this. That one file answers every unmatched
   * URL across all locale trees, so its chrome has to adopt the locale from the
   * address bar instead of the `zh` this shell was rendered with.
   */
  deriveLocaleFromPath?: boolean;
}>;

// Color mode, accent and motion come from @astrodx/ui, built from the same
// storage keys and presets as its ThemeProvider and MotionProvider. The
// music-player attribute is web's own and mirrors music-player-preferences.ts.
const MUSIC_PLAYER_BOOT_SCRIPT = `(function(){var e=document.documentElement;try{var s=JSON.parse(localStorage.getItem('astrodx-music-player-prefs-v1')||'{}');e.dataset.musicPlayer=s.enabled===false?'off':(s.collapsed===false?'expanded':'collapsed');}catch(x){e.dataset.musicPlayer='collapsed';}})();`;
const NO_FLASH_BOOT_SCRIPT = themeBootScript({ storageFallback: "system" })
  + initialCanvasScript + MUSIC_PLAYER_BOOT_SCRIPT + compatibilityBootScript() + navigationMotionBootScript();

// Only normalize a real detail document. A static 404 can be served at any
// path, so require the page's own canonical link before touching history.
const CHART_PATH_BOOT_SCRIPT = String.raw`(function(){
  var m=/^(\/charts\/[0-9]+)(?:\.html|\/)$/.exec(location.pathname);
  var link=m&&document.querySelector('link[rel=canonical]');
  if(!link)return;
  try{
    if(new URL(link.href).pathname===m[1])history.replaceState(history.state,'',m[1]+location.search+location.hash);
  }catch{}
})();`;

/**
 * Shared by both html-owning layouts. The color-scheme meta lands early in
 * <head>, so the browser paints the pre-CSS blank canvas in the OS color mode
 * instead of default white — the main source of the dark-mode reload flash.
 * theme-color matches --background (hex: theme-color meta parsing of oklch is
 * not universal) for browser UI surfaces around the page.
 */
export const rootViewport: Viewport = {
  colorScheme: "dark light",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: canvasColors.dark },
    { media: "(prefers-color-scheme: light)", color: canvasColors.light },
  ],
};

// Third-party services warmed early: the pageview counter (fetched on every
// page) and the comment backend (fetched on chart detail pages).
const COUNTER_HOST = "https://bsz.saop.cc";
const COMMENT_HOST = "https://artalk.saop.cc";

export async function RootLayoutShell({
  children,
  lang,
  locale,
  deriveLocaleFromPath = false,
}: RootLayoutShellProps) {
  const catalog = await readCatalog();
  const musicVersions = (await readVersionGroups()).filter(
    (version) => version.imageIndex !== null && version.count > 0
  );
  const initialMusicVersionId = musicVersions[0]?.imageIndex ?? 0;
  // One immediately playable track keeps the global layout payload small.
  // The complete 27-version manifest is fetched only when playback or the
  // playlist panel is requested.
  const initialMusicTracks = musicTracksForVersion(
    catalog,
    initialMusicVersionId
  ).slice(0, 1);
  const dictionary = getDictionary(locale);
  const updatedDate = catalog.generated_at.slice(0, 10);

  return (
    <html lang={lang} className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* The Pages export places this ahead of Next's blocking stylesheets.
            Keep it inside <html> so the inline tag also works in React 19. */}
        <script
          id="theme-init"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed build-time script with no user input
          dangerouslySetInnerHTML={{ __html: NO_FLASH_BOOT_SCRIPT }}
        />
        {/* Native navigation decides opt-in before streamed page content and
            external styles finish loading. Keep this tiny rule in the shell. */}
        <style>{"@view-transition{navigation:auto;types:adx-document;}"}</style>
        {/* Include the floating chrome in the first snapshot too. The page's
            main can be a streamed loading boundary that is later replaced. */}
        <link rel="expect" href="#adx-shell-ready" blocking="render" />
      </head>
      <body data-clarity-mask="true" className="adx-site adx-material min-h-full bg-background text-foreground">
        {/* The canonical link has parsed by now. Normalize before hydration. */}
        <script
          id="chart-path-init"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed build-time script with no user input
          dangerouslySetInnerHTML={{ __html: CHART_PATH_BOOT_SCRIPT }}
        />
        {/* Resource hints — every cover image is served from this cross-origin
            host; preconnect already implies DNS resolution, so no dns-prefetch
            fallback for it. The dns-prefetch below are for hosts we only warm. */}
        <link rel="preconnect" href={CHART_MEDIA_ORIGIN} crossOrigin="" />
        <link rel="dns-prefetch" href={COUNTER_HOST} />
        <link rel="dns-prefetch" href={COMMENT_HOST} />
        {/* Reuse terms in the two places a scraper is most likely to look at
            the markup rather than the page text. A static export cannot send a
            `Link: rel=license` header, so this is the header's stand-in. */}
        <link
          rel="license"
          href="https://creativecommons.org/licenses/by/4.0/"
        />
        <meta
          name="copyright"
          content={`${dictionary.siteName} — https://adxdls.saop.cc`}
        />
        <ServiceWorkerRetirement />
        <JavaScriptRequired locale={locale} />
        <a
          id="skip-to-main-content"
          href="#main-content"
          className="sr-only rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50"
        >
          {dictionary.nav.skipToContent}
        </a>
        <ThemeProvider>
          <BrowserCompatibilityProvider>
          <TooltipProvider>
            <SWRProvider>
            <PageViewsProvider>
              <div className="site-shell-background flex min-h-screen flex-col">
                <SiteBanners locale={locale} />
                <SiteHeader totalEntries={catalog.total_entries} />
                <PageTransition>{children}</PageTransition>
                <SiteFooter locale={locale} updatedDate={updatedDate} deriveLocaleFromPath={deriveLocaleFromPath} />
                <AnalyticsPreferences locale={locale} />
                <BackToTop locale={locale} deriveLocaleFromPath={deriveLocaleFromPath} />
              </div>
              {/* Live2D 看板娘 (bottom-right, wide screens only). Before the
                  dock so its pinned view-transition group paints under it. */}
              <MascotWidget locale={locale} />
              <MusicPlayer
                locale={locale}
                versions={musicVersions}
                initialVersionId={initialMusicVersionId}
                initialTracks={initialMusicTracks}
              />
              {/* Task controls paint above the same-layer player when space is
                  tight; menus and modal portals continue to paint above both. */}
              <DownloadDock locale={locale} />
              {/* Global maimai-style tap feedback rings (decorative). */}
              <TapRipple />
            </PageViewsProvider>
            </SWRProvider>
          </TooltipProvider>
          </BrowserCompatibilityProvider>
        </ThemeProvider>
        <span id="adx-shell-ready" hidden />
      </body>
    </html>
  );
}

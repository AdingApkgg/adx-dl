import { getBrowserCompatibilityCopy } from "@/lib/browser-compatibility-copy";
import type { Locale } from "@/lib/i18n";

// Only a browser with scripting disabled parses this style. The notice also
// works in the tiny chart alias documents, which have no site stylesheet.
export function JavaScriptRequired({ locale }: { locale: Locale }) {
  return (
    <noscript>
      <style>{`
        :root { color-scheme: light dark }
        body { background: Canvas; color: CanvasText; margin: 0 }
        body > :not(noscript) { display: none !important }
        [data-no-script-notice] {
          display: grid; place-items: center; min-height: 100vh; margin: 0;
          padding: 1.5rem; box-sizing: border-box; text-align: center; font: 1rem/1.6 system-ui, sans-serif
        }
      `}</style>
      <p data-no-script-notice="">{getBrowserCompatibilityCopy(locale).noScript}</p>
    </noscript>
  );
}

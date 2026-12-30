import { MOTION_MODES, MOTION_STORAGE_KEY } from "../motion/constants";
import { resolveReducedMotion } from "../motion/policy";
import { ACCENT_COLORS, ACCENT_STORAGE_KEY, THEME_STORAGE_KEY } from "./constants";

/**
 * The no-flash boot script. Inline it so it runs during HTML parse, before the
 * first paint: it puts the stored color mode, accent and motion settings on
 * <html> (the `dark` class, an inline `color-scheme`, `data-accent`,
 * `data-motion`, `data-reduced-motion`) exactly as ThemeProvider and
 * MotionProvider will after hydration, using the same storage keys and presets
 * (and the same mapping of the legacy "1"/"0" motion values).
 *
 * An explicit light/dark mode wins; otherwise the color mode follows the OS.
 * The inline colorScheme tells the browser the right canvas color while the
 * render-blocking stylesheet is still loading (the CSS `color-scheme` only
 * kicks in afterwards) — without it a dark-mode reload flashes white.
 *
 * Apps may append their own statements after it (web adds its music-player
 * attribute). The result contains no user input and no "<", so it is safe to
 * inline.
 */
export function themeBootScript({
  storageFallback = "dark",
  colorSchemeOnly = false,
}: { storageFallback?: "dark" | "system"; colorSchemeOnly?: boolean } = {}): string {
  const themeKey = JSON.stringify(THEME_STORAGE_KEY);
  // A denied storage read is independent of the OS media query. Static pages
  // can follow ThemeProvider's system preference even in a locked-down tab.
  const colorScheme = [
    "(function(){var e=document.documentElement;",
    `var t='${storageFallback === "system" ? "system" : "dark"}';try{t=localStorage.getItem(${themeKey});}catch(x){}`,
    "var m=true;try{m=window.matchMedia('(prefers-color-scheme: dark)').matches;}catch(x){}",
    "var d=t==='dark'||(t!=='light'&&m);e.classList.toggle('dark',d);e.style.colorScheme=t==='light'?'only light':(d?'dark':'light');",
    "})();",
  ].join("");
  if (colorSchemeOnly) return colorScheme;
  const accentKey = JSON.stringify(ACCENT_STORAGE_KEY);
  const accents = JSON.stringify(ACCENT_COLORS);
  const motionKey = JSON.stringify(MOTION_STORAGE_KEY);
  const motionModes = JSON.stringify(MOTION_MODES);
  const resolveMotion = resolveReducedMotion.toString();
  return [
    colorScheme,
    "(function(){var e=document.documentElement;",
    `try{var a=localStorage.getItem(${accentKey});var c=${accents};e.dataset.accent=c.indexOf(a)>=0?a:'blue';}catch(x){e.dataset.accent='blue';}`,
    `var p='system';try{p=localStorage.getItem(${motionKey});p=p==='1'?'off':(p==='0'?'system':p);p=${motionModes}.indexOf(p)>=0?p:'system';}catch(x){}e.dataset.motion=p;var r=false;try{r=typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(x){}e.toggleAttribute('data-reduced-motion',(${resolveMotion})(p,r));`,
    "})();",
  ].join("");
}

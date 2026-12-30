import { describe, expect, test } from "vitest";

import { parseMotionMode } from "../motion";
import { MOTION_STORAGE_KEY } from "../motion/constants";
import { themeBootScript } from "./boot-script";
import { ACCENT_COLORS, ACCENT_STORAGE_KEY, THEME_STORAGE_KEY } from "./constants";
import { parseAccentColor } from "./theme-provider";

type Html = {
  classes: Set<string>;
  attributes: Set<string>;
  style: { colorScheme?: string };
  dataset: Record<string, string>;
};

// Runs the script against a fake <html>, localStorage and matchMedia: the only
// browser APIs it touches. `stale` starts <html> as a previous visit left it
// (dark class and reduced-motion attribute already set), so the script has to
// remove them, not just avoid adding them.
function run(
  stored: Record<string, string>,
  { prefersDark = false, storageThrows = false, stale = false, missingMedia = false, prefersReduced = false } = {},
  script = themeBootScript()
): Html {
  const html: Html = {
    classes: new Set(stale ? ["dark"] : []),
    attributes: new Set(stale ? ["data-reduced-motion"] : []),
    style: {},
    dataset: {},
  };
  const documentElement = {
    classList: {
      add: (name: string) => html.classes.add(name),
      toggle: (name: string, force: boolean) => (force ? html.classes.add(name) : html.classes.delete(name)),
    },
    style: html.style,
    dataset: html.dataset,
    toggleAttribute: (name: string, force: boolean) =>
      force ? html.attributes.add(name) : html.attributes.delete(name),
  };
  const localStorage = {
    getItem: (key: string) => {
      if (storageThrows) throw new Error("storage is disabled");
      return stored[key] ?? null;
    },
  };
  const window = { matchMedia: missingMedia ? undefined : (query: string) => ({ matches: query.includes("reduced-motion") ? prefersReduced : prefersDark }) };
  new Function("document", "localStorage", "window", script)({ documentElement }, localStorage, window);
  return html;
}

describe("themeBootScript", () => {
  test("keeps the storage keys existing visitors already have", () => {
    expect(THEME_STORAGE_KEY).toBe("theme");
    expect(ACCENT_STORAGE_KEY).toBe("astrodx-accent");
    expect(MOTION_STORAGE_KEY).toBe("adx-reduce-motion");
  });

  test("an explicit light or dark mode wins, anything else follows the OS", () => {
    const cases: [string | undefined, boolean, boolean][] = [
      ["light", true, false],
      ["dark", false, true],
      ["system", true, true],
      ["system", false, false],
      [undefined, true, true],
      [undefined, false, false],
      ["solarized", false, false],
    ];
    for (const stale of [false, true]) {
      for (const [stored, prefersDark, dark] of cases) {
        const html = run(stored === undefined ? {} : { [THEME_STORAGE_KEY]: stored }, { prefersDark, stale });
        expect(html.classes.has("dark")).toBe(dark);
        expect(html.style.colorScheme).toBe(stored === "light" ? "only light" : dark ? "dark" : "light");
      }
    }
  });

  test("uses the runtime dark fallback when matchMedia is missing", () => {
    expect(run({}, { missingMedia: true }).style.colorScheme).toBe("dark");
    expect(run({ [THEME_STORAGE_KEY]: "system" }, { missingMedia: true }).classes.has("dark")).toBe(true);
    expect(run({ [THEME_STORAGE_KEY]: "light" }, { missingMedia: true }).style.colorScheme).toBe("only light");
  });

  test("applies the same accent as ThemeProvider", () => {
    for (const stored of [undefined, ...ACCENT_COLORS, "system-purple", ""]) {
      const html = run(stored === undefined ? {} : { [ACCENT_STORAGE_KEY]: stored });
      expect(html.dataset.accent).toBe(parseAccentColor(stored ?? null));
    }
  });

  test("applies the same motion mode as MotionProvider, legacy 1/0 values included", () => {
    for (const stale of [false, true]) {
      for (const stored of [undefined, "1", "0", "system", "on", "off", "unknown"]) {
        const html = run(stored === undefined ? {} : { [MOTION_STORAGE_KEY]: stored }, { stale });
        const mode = parseMotionMode(stored ?? null);
        expect(html.dataset.motion).toBe(mode);
        expect(html.attributes.has("data-reduced-motion")).toBe(mode === "off");
      }
    }
  });

  test("falls back to dark, blue and the OS motion setting when storage throws", () => {
    const html = run({}, { storageThrows: true });
    expect(html.classes.has("dark")).toBe(true);
    expect(html.style.colorScheme).toBe("dark");
    expect(html.dataset.accent).toBe("blue");
    expect(html.dataset.motion).toBe("system");
    expect(html.attributes.has("data-reduced-motion")).toBe(false);
  });

  test("a page and its short redirect can both follow the OS when storage is denied", () => {
    for (const colorSchemeOnly of [false, true]) {
      const script = themeBootScript({ storageFallback: "system", colorSchemeOnly });
      for (const prefersDark of [false, true]) {
        const html = run({}, { prefersDark, storageThrows: true, stale: !prefersDark }, script);
        expect(html.classes.has("dark")).toBe(prefersDark);
        expect(html.style.colorScheme).toBe(prefersDark ? "dark" : "light");
        expect(html.dataset.motion).toBe(colorSchemeOnly ? undefined : "system");
      }
      expect(run({}, { storageThrows: true, missingMedia: true }, script).style.colorScheme).toBe("dark");
    }
  });

  test("sets effective reduced motion before paint, including when storage is denied", () => {
    expect(run({}, { prefersReduced: true }).attributes.has("data-reduced-motion")).toBe(true);
    expect(run({ [MOTION_STORAGE_KEY]: "on" }, { prefersReduced: true }).attributes.has("data-reduced-motion")).toBe(false);
    expect(run({}, { prefersReduced: true, storageThrows: true }).attributes.has("data-reduced-motion")).toBe(true);
  });

  test("is safe to inline in a script tag", () => {
    expect(themeBootScript()).not.toContain("<");
  });
});

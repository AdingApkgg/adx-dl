import {
  createDarkTheme,
  createLightTheme,
  type BrandVariants,
  type Theme,
  webDarkTheme,
  webLightTheme,
} from "@fluentui/react-components";

const accentSeeds = {
  violet: "#7547ad",
  teal: "#087972",
  orange: "#ac501d",
  rose: "#ab3d62",
};

function accentRamp(seed: string): BrandVariants {
  return {
    10: mix(seed, 93, "black"), 20: mix(seed, 83, "black"),
    30: mix(seed, 72, "black"), 40: mix(seed, 59, "black"),
    50: mix(seed, 44, "black"), 60: mix(seed, 29, "black"),
    70: mix(seed, 14, "black"), 80: seed,
    90: mix(seed, 12, "white"), 100: mix(seed, 23, "white"),
    110: mix(seed, 34, "white"), 120: mix(seed, 45, "white"),
    130: mix(seed, 56, "white"), 140: mix(seed, 69, "white"),
    150: mix(seed, 79, "white"), 160: mix(seed, 90, "white"),
  };
}

function mix(seed: string, amount: number, neutral: "black" | "white") {
  return `color-mix(in srgb, ${seed}, ${neutral} ${amount}%)`;
}

function themeRule(selector: string, theme: Theme, base?: Theme) {
  const declarations = (Object.keys(theme) as Array<keyof Theme>)
    .filter(key => theme[key] !== base?.[key])
    .map(key => `--inote-${key}:${theme[key]}`)
    .join(";");
  return `${selector}{${declarations}}`;
}

// Keep the provider theme stable across hydration. The existing head boot
// script chooses the saved scheme and accent before the first paint.
export const fluentTheme = Object.fromEntries(
  Object.keys(webLightTheme).map(key => [key, `var(--inote-${key})`])
) as unknown as Theme;

export const themeCss = [
  themeRule("body.community-fluent", webLightTheme),
  themeRule("html.dark body.community-fluent", webDarkTheme, webLightTheme),
  ...Object.entries(accentSeeds).flatMap(([name, seed]) => {
    const palette = accentRamp(seed);
    return [
      themeRule(`html:not(.dark)[data-accent="${name}"] body.community-fluent`, createLightTheme(palette), webLightTheme),
      themeRule(`html.dark[data-accent="${name}"] body.community-fluent`, createDarkTheme(palette), webDarkTheme),
    ];
  }),
].join("");

import { describe, expect, test } from "bun:test";
import { aboutSections } from "@/lib/about-content";
import { locales } from "@/lib/i18n";

const siteHeading = {
  zh: "关于本站",
  en: "About This Site",
  ja: "本サイトについて",
  zht: "關於本站",
  id: "Tentang Situs Ini",
  vi: "Giới thiệu trang web",
  ko: "사이트 소개",
  ms: "Tentang Laman Ini",
  fil: "Tungkol sa Site na Ito",
};
const articleLocales = new Set([
  ...locales,
  ...(Object.keys(siteHeading) as (keyof typeof siteHeading)[]),
]);

describe("about content", () => {
  for (const locale of articleLocales) {
    test(`${locale}: preserves every section and credit link`, () => {
      expect(aboutSections).toHaveProperty(locale);
      const sections = aboutSections[locale];
      expect(sections[0].heading).toBe(siteHeading[locale]);
      expect(sections.map(({ id }) => id)).toEqual([
        "site",
        "contact",
        "tech",
        "credits",
        "sister-sites",
        "disclaimer",
      ]);
      for (const [index, section] of sections.entries()) {
        const source = aboutSections.en[index];
        expect(section.blocks.map(({ type }) => type)).toEqual(source.blocks.map(({ type }) => type));
        for (const [blockIndex, block] of section.blocks.entries()) {
          const sourceBlock = source.blocks[blockIndex];
          if (locale !== "en" && block.type === "p" && sourceBlock.type === "p") {
            expect(block.text.trim()).not.toBe("");
            expect(block.text).not.toBe(sourceBlock.text);
          }
          if (block.type === "links" && sourceBlock.type === "links") {
            expect(block.items.map(({ url }) => url)).toEqual(sourceBlock.items.map(({ url }) => url));
          }
        }
      }
      const articleText = JSON.stringify(sections);
      for (const token of ["Next.js", "GitHub Pages", "Cloudflare R2", "Artalk", "PWA", "© 2026 Asuna", "SEGA", "Claude", "GPT"]) {
        expect(articleText).toContain(token);
      }
    });
  }
});

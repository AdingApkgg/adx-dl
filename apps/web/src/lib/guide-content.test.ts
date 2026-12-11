import { describe, expect, test } from "bun:test";

import {
  GUIDE_SECTION_IDS,
  guideFaqItems,
  guideHowToSteps,
  guideSections,
} from "@/lib/guide-content";
import { getDictionary, isSupportedLocale, locales } from "@/lib/i18n";

const newLocaleCopy = {
  zht: { heading: "安裝 AstroDX", wiki: "cn" },
  id: { heading: "Memasang AstroDX", wiki: "en" },
  vi: { heading: "Cài đặt AstroDX", wiki: "en" },
  ko: { heading: "AstroDX 설치하기", wiki: "en" },
  ms: { heading: "Memasang AstroDX", wiki: "en" },
  fil: { heading: "Pag-install ng AstroDX", wiki: "en" },
} as const;
const articleLocales = new Set([
  ...locales,
  ...(Object.keys(newLocaleCopy) as (keyof typeof newLocaleCopy)[]),
]);

describe("guide content", () => {
  for (const [locale, { heading, wiki }] of Object.entries(newLocaleCopy)) {
    test(`${locale}: translates the full guide and only links to known Wiki pages`, () => {
      expect(guideSections).toHaveProperty(locale);
      const sections = guideSections[locale as keyof typeof newLocaleCopy];
      expect(sections[0].heading).toBe(heading);

      const wikiRoot = "https://wiki.astrodx.com";
      const wikiTargets = new Map(
        ["", "/install/ios", "/install/android"].map((path) => [
          `${wikiRoot}/en${path}`,
          `${wikiRoot}/${wiki}${path}`,
        ]),
      );
      const wikiLinks: string[] = [];
      for (const [sectionIndex, section] of sections.entries()) {
        const source = guideSections.en[sectionIndex];
        expect(section.blocks.map(({ type }) => type)).toEqual(source.blocks.map(({ type }) => type));
        for (const [blockIndex, block] of section.blocks.entries()) {
          const sourceBlock = source.blocks[blockIndex];
          if (block.type === "p" && sourceBlock.type === "p") {
            expect(block.text.trim()).not.toBe("");
            expect(block.text).not.toBe(sourceBlock.text);
          }
          if (block.type !== "p" && sourceBlock.type !== "p") {
            expect(block.items).toHaveLength(sourceBlock.items.length);
          }
          if (block.type === "links" && sourceBlock.type === "links") {
            const links = block.items.map(({ url }) => url);
            wikiLinks.push(...links.filter((url) => url.startsWith(`${wikiRoot}/`)));
            expect(links).toEqual(sourceBlock.items.map(({ url }) => wikiTargets.get(url) ?? url));
          }
        }
      }
      expect(wikiLinks).toEqual([...wikiTargets.values()]);
      const guideText = sections.map(({ blocks }) => JSON.stringify(blocks)).join(" ");
      for (const token of [".adx.zip", ".tar.gz", ".bin", "pv.mp4", "manifest.json", "track.mp3", "bg.png", "IOException: Permission denied", "levels", "collections", "LocalSend"]) {
        expect(guideText).toContain(token);
      }
    });
  }

  test("translated download steps use the same labels as the site's buttons", () => {
    for (const locale of Object.keys(newLocaleCopy) as (keyof typeof newLocaleCopy)[]) {
      if (!isSupportedLocale(locale)) continue;
      const { detail, downloads } = getDictionary(locale);
      const steps = guideHowToSteps(locale).find(({ anchor }) => anchor === "download")!.text;
      for (const label of [
        detail.downloadIncludeVideo,
        downloads.saveArchive,
        downloads.saveAgain,
        downloads.confirmSavedBatch,
        downloads.releaseSavedBatch,
        downloads.historyTitle,
      ]) {
        expect(steps).toContain(label);
      }
    }
  });

  test("every locale ships the same sections in the same order", () => {
    for (const locale of articleLocales) {
      expect(guideSections[locale].map((section) => section.id)).toEqual([
        ...GUIDE_SECTION_IDS,
      ]);
      for (const section of guideSections[locale]) {
        expect(section.heading.length).toBeGreaterThan(0);
        expect(section.blocks.length).toBeGreaterThan(0);
      }
    }
  });

  test("FAQ items come from the rendered troubleshooting section", () => {
    for (const locale of articleLocales) {
      const items = guideFaqItems(locale);
      const rendered = guideSections[locale]
        .find((section) => section.id === "troubleshooting")!
        .blocks.flatMap((block) => (block.type === "qa" ? block.items : []));

      expect(items).toEqual(rendered);
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item.q.length).toBeGreaterThan(0);
        expect(item.a.length).toBeGreaterThan(0);
      }
    }
  });

  test("HowTo steps cover the walkthrough sections and anchor at them", () => {
    for (const locale of articleLocales) {
      const steps = guideHowToSteps(locale);

      expect(steps.map((step) => step.anchor)).toEqual([
        "install",
        "download",
        "import",
      ]);
      for (const step of steps) {
        expect(step.name.length).toBeGreaterThan(0);
        expect(step.text.length).toBeGreaterThan(0);
      }
    }
  });

  test("HowTo step text flattens prose and lists but drops link blocks", () => {
    const [install] = guideHowToSteps("en");

    expect(install.text).toContain("AstroDX is a community-built");
    expect(install.text).toContain("Android: download the latest APK");
    expect(install.text).not.toContain("https://");
  });

  /**
   * These two assertions exist because the first draft of this page was written
   * from memory instead of from the wiki, and got both facts backwards: it told
   * iOS users to sideload an IPA (AstroDX has been on the App Store since
   * 2026-05) and told everyone to drop charts into `levels/` (which the wiki
   * lists as a known way to end up with no songs). Both read plausibly, so the
   * cheapest guard is to fail the build if either comes back.
   */
  test("points iOS at the App Store, not at a sideloading tool", () => {
    for (const locale of articleLocales) {
      const install = guideHowToSteps(locale).find((step) => step.anchor === "install");
      expect(install).toBeDefined();
      expect(install!.text).toContain("App Store");
      // Naming AltStore/SideStore can only be an instruction — unlike the word
      // "sideload", which the copy uses to say the old advice is retired.
      for (const tool of ["AltStore", "SideStore"]) {
        expect(install!.text).not.toContain(tool);
      }
    }
  });

  test("never sends the reader into the levels folder", () => {
    for (const locale of ["zh", "en", "ja"] as const) {
      const importStep = guideHowToSteps(locale).find((step) => step.anchor === "import");
      expect(importStep).toBeDefined();
      // `levels` is still mentioned — the guide explains what the folder holds
      // and warns against using it — but never as a destination.
      for (const instruction of ["into the levels", "放进 levels", "levels に入れ", "levels/"]) {
        expect(importStep!.text).not.toContain(instruction);
      }
    }
  });
});

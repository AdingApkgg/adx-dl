import { describe, expect, mock, test } from "bun:test";
import { themeBootScript } from "@astrodx/ui/theme";
import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

mock.module("@/lib/catalog", () => {
  const catalog = {
    generated_at: "2026-06-12T00:00:00.000Z",
    total_entries: 42,
    categories: {
      Official: ["舞萌DX 2024", "舞萌DX 2025"],
    },
    entries: [],
  };

  return {
    readCatalog: async () => catalog,
    readCatalogEntries: async () => [],
    readEntryById: async () => undefined,
    readEntryByRouteSlug: async () => undefined,
    readRelatedEntries: async () => [],
    readRouteSlugs: async () => [],
    readCanonicalSlugs: async () => [],
    readVersionGroups: async () => [],
    readVersionGroup: async () => undefined,
    readVersionRouteIds: async () => [],
    readPackableAliasIndex: async () => ({}),
  };
});

describe("root layout language", () => {
  test("the shared app root owns global scripts across locale transitions", async () => {
    const { default: RootLayout } = await import("./layout");
    const layout = RootLayout({ children: <div>content</div> });
    const children = Children.toArray(
      (layout as ReactElement<{ children: ReactNode }>).props.children
    );
    const scriptIds = children.flatMap((child) =>
      isValidElement<{ id?: string }>(child) && child.props.id
        ? [child.props.id]
        : []
    );

    // The no-flash boot script is NOT here: React 19 rejects inline scripts
    // rendered outside the <html> tree, so it lives in RootLayoutShell.
    expect(scriptIds).toEqual(["speculation-rules"]);
  });

  test("the shell starts theme setup in the head and normalizes real chart URLs before content", async () => {
    const { RootLayoutShell } = await import("./root-layout-shell");
    const shell = (await RootLayoutShell({
      children: <div>content</div>,
      lang: "zh-CN",
      locale: "zh",
    })) as ReactElement<{ children: ReactNode }>;

    expect(shell.type).toBe("html");
    function firstScript(parent: string, id: string) {
      const element = Children.toArray(shell.props.children).find(
        (child): child is ReactElement<{ children: ReactNode }> =>
          isValidElement(child) && child.type === parent
      );
      const [firstChild] = Children.toArray(element?.props.children);
      if (!isValidElement<{ id: string; dangerouslySetInnerHTML: { __html: string } }>(firstChild)) {
        throw new Error(`Missing ${id} in ${parent}`);
      }
      expect(firstChild.type).toBe("script");
      expect(firstChild.props.id).toBe(id);
      return firstChild.props.dangerouslySetInnerHTML.__html;
    }
    const bootScript = firstScript("head", "theme-init");
    // The shared color mode / accent / motion part first, then web's music player.
    expect(bootScript.startsWith(themeBootScript({ storageFallback: "system" }))).toBe(true);
    expect(bootScript).toContain("var(--background,");
    expect(bootScript).toContain("astrodx-music-player-prefs-v1");

    const normalize = new Function("document", "location", "history", firstScript("body", "chart-path-init"));
    const state = { saved: true };
    const replaceState = mock(() => {});
    const suffix = { search: "?diff=4&x=a%2Bb&x=2", hash: "#download" };
    function visit(pathname: string, canonical: string | null) {
      const link = canonical ? { href: `https://site.example${canonical}` } : null;
      normalize({ querySelector: () => link }, { pathname, ...suffix }, { state, replaceState });
    }
    visit("/charts/12065.html", "/charts/12065");
    visit("/charts/12065/", "/charts/12065");
    visit("/charts/12065", "/charts/12065");
    visit("/charts/999999.html", null);
    visit("/charts/1.html", "/charts/12065");
    visit("/preview/12065.html", "/preview/12065");
    visit("/charts/../12065.html", "/charts/../12065");
    expect(replaceState).toHaveBeenCalledTimes(2);
    expect(replaceState).toHaveBeenCalledWith(state, "", "/charts/12065?diff=4&x=a%2Bb&x=2#download");
  });

  test("default and localized root layouts render locale specific html lang", async () => {
    const { default: DefaultRootLayout } = await import("./(default)/layout");
    const { default: LocalizedRootLayout } = await import("./[locale]/layout");

    const zhLayout = await DefaultRootLayout({
      children: <div>zh</div>,
    });
    const enLayout = await LocalizedRootLayout({
      children: <div>en</div>,
      params: Promise.resolve({ locale: "en" }),
    });
    const jaLayout = await LocalizedRootLayout({
      children: <div>ja</div>,
      params: Promise.resolve({ locale: "ja" }),
    });

    const zhtLayout = await LocalizedRootLayout({
      children: <div>zht</div>,
      params: Promise.resolve({ locale: "zht" }),
    });

    expect(zhtLayout.props.lang).toBe("zh-Hant");
    expect(zhLayout.props.lang).toBe("zh-CN");
    expect(enLayout.props.lang).toBe("en");
    expect(jaLayout.props.lang).toBe("ja");
  });
});

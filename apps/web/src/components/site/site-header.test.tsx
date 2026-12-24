import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push() {} }),
}));

describe("SiteHeader", () => {
  test("renders localized navigation and language switcher for localized detail routes", async () => {
    mock.module("next/navigation", () => ({
      usePathname: () => "/ja/charts/song-3",
      useRouter: () => ({ push() {} }),
    }));

    const { SiteHeader } = await import("./site-header");
    const html = renderToStaticMarkup(<SiteHeader totalEntries={42} />);

    expect(html).toContain("ホーム");
    expect(html).toContain("曲一覧");
    expect(html).toContain("ランダム");
    expect(html).toContain('href="/ja"');
    expect(html).toContain('href="/ja/charts"');
    expect(html).toContain('href="/ja/library"');
    expect(html).toContain('href="/ja/teams"');
    expect(html).not.toContain('href="/ja/search"');
    // Search is an icon-only deep link into the browse catalog's filter box.
    expect(html).toContain('href="/ja/charts?focus=search"');
    expect(html).toContain('aria-label="検索"');
    // Language, theme, motion and download defaults now live behind one panel.
    // Only the settings trigger is mounted in closed server-rendered markup.
    expect(html).toContain('aria-label="設定を開く"');
    expect(html).not.toContain('aria-label="テーマ切り替え"');
  });

  test("renders zh navigation and locale roots on the default locale home route", async () => {
    mock.module("next/navigation", () => ({
      usePathname: () => "/",
      useRouter: () => ({ push() {} }),
    }));

    const { SiteHeader } = await import("./site-header");
    const html = renderToStaticMarkup(<SiteHeader totalEntries={7} />);

    expect(html).toContain("首页");
    expect(html).toContain("曲库");
    expect(html).toContain("随机");
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/charts"');
    expect(html).not.toContain('href="/search"');
    expect(html).toContain('href="/charts?focus=search"');
    expect(html).toContain('aria-label="搜索"');
    expect(html).toContain('aria-label="打开设置"');
    const sidebar = html.match(/<nav\b[^>]*site-navigation-links[^>]*>(.*?)<\/nav>/s)?.[1];
    expect(sidebar).toContain('href="/library"');
    expect(sidebar).toContain('href="/teams"');
    expect(sidebar).not.toContain('<button');
    const tabBar = html.slice(html.indexOf("data-mobile-tabbar-root"));
    expect([...tabBar.matchAll(/>(首页|公告|搜谱|社群|更多)</g)].map((match) => match[1])).toEqual([
      "首页", "公告", "搜谱", "社群", "更多",
    ]);
    expect(tabBar).toContain('href="/charts?focus=search"');
    expect(tabBar).toContain('href="/community"');
    expect(tabBar).not.toContain('href="/charts"');
    expect(tabBar).not.toContain(">曲库<");
    expect(html).not.toContain('aria-label="切换主题"');
  });

  test("marks the community tab active without activating More", async () => {
    mock.module("next/navigation", () => ({
      usePathname: () => "/community",
      useRouter: () => ({ push() {} }),
    }));
    const { SiteHeader } = await import("./site-header");
    const html = renderToStaticMarkup(<SiteHeader totalEntries={7} />);
    const tabBar = html.slice(html.indexOf("data-mobile-tabbar-root"));
    expect(tabBar.match(/<a\b[^>]*href="\/community"[^>]*>/)?.[0]).toContain('aria-current="page"');
    expect(tabBar.match(/aria-current="page"/g)).toHaveLength(1);
    expect(tabBar).not.toContain('aria-current="true"');
  });

  test("marks More current for library pages with localized links", async () => {
    mock.module("next/navigation", () => ({
      usePathname: () => "/fil/library",
      useRouter: () => ({ push() {} }),
    }));
    const { SiteHeader } = await import("./site-header");
    const html = renderToStaticMarkup(<SiteHeader totalEntries={7} />);
    const tabBar = html.slice(html.indexOf("data-mobile-tabbar-root"));

    expect(tabBar).toContain('href="/fil/charts?focus=search"');
    expect(tabBar).toContain('title="Maghanap ng chart"');
    expect(tabBar.match(/<button\b[^>]*>/)?.[0]).toContain('aria-current="true"');
    expect(tabBar).not.toContain('aria-current="page"');
  });

  test("static HTML is pinned for view transitions and starts expanded", async () => {
    mock.module("next/navigation", () => ({
      usePathname: () => "/",
      useRouter: () => ({ push() {} }),
    }));

    const { SiteHeader } = await import("./site-header");
    const html = renderToStaticMarkup(<SiteHeader totalEntries={7} />);

    // The chrome stays put during the branded page transition (globals.css).
    expect(html).toContain("view-transition-name:site-header");
    expect(html).toContain("view-transition-name:mobile-tabbar");
    // The app bar keeps a stable height as the brand compacts on scroll.
    expect(html).toContain("site-navigation-layout flex min-h-14");
    expect(html).not.toContain("opacity:0");
  });
});

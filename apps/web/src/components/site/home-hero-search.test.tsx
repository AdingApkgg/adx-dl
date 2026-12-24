import { expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

// The hero search is a client component that calls useRouter; stub the
// navigation hooks so the server-rendered markup test has a router context.
mock.module("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import { HomeHeroSearch } from "@/components/site/home-hero-search";

function renderHero() {
  return renderToStaticMarkup(
    <HomeHeroSearch
      searchHref="/search"
      placeholder="搜索曲名、别名、曲师、版本..."
      submitLabel="搜索"
      quickLabel="快速筛选"
      genres={[
        { id: 101, label: "POPS＆アニメ", badge: "badge-a" },
        { id: 102, label: "niconico＆VOCALOID", badge: "badge-b" },
      ]}
    />
  );
}

test("static HTML keeps the real placeholder for crawlers and no-JS readers", () => {
  const html = renderHero();
  // The cycling-placeholder overlay is post-hydration only: the attribute is
  // present and never CSS-hidden in the prerendered markup.
  expect(html).toContain('placeholder="搜索曲名、别名、曲师、版本..."');
  expect(html).not.toContain("placeholder:text-transparent");
  expect(html).toContain('role="search"');
  expect(html).toContain('action="/search"');
  expect(html).toContain('method="get"');
  expect(html).toContain('name="q"');
  expect(html).toContain('aria-label="搜索"');
  expect(html).not.toContain("data-home-search-submit");
  expect(html).toContain('data-size="default"');
  expect(html).toContain('data-icon="inline-start"');
});

test("genre chips render fully visible in static HTML (transform-only cascade)", () => {
  const html = renderHero();
  expect(html).toContain("POPS＆アニメ");
  expect(html).toContain("niconico＆VOCALOID");
  expect(html).not.toMatch(/opacity:\s?0[;"]/);
});

test("only the branded search uses the AstroDX Start frame around its localized submit", () => {
  const html = renderToStaticMarkup(
    <HomeHeroSearch
      searchHref="/charts"
      placeholder="搜索曲名、别名、曲师、版本..."
      submitLabel="搜索曲库"
      tone="brand"
    />
  );

  const button = html.match(/<button\b[^>]*>.*?<\/button>/)?.[0] ?? "";
  expect(button).toContain('type="submit"');
  expect(button).toContain('data-variant="default"');
  expect(button).toContain('data-size="lg"');
  expect(button).toContain('aria-label="搜索曲库"');
  expect(button).toContain('data-home-search-submit="astrodx-start"');
  expect(button).toContain("data-home-search-label");
  expect(button).toContain('>搜索曲库</span>');
  expect(button).not.toContain('data-icon="inline-start"');
});

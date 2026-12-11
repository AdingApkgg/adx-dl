import { describe, expect, test } from "bun:test";

import {
  getOptionalIndexNowConfig,
  assertValidIndexNowConfig,
  buildIndexNowKeyLocation,
  buildIndexNowPayload,
  buildIndexNowUrlList,
  diffChangedSlugs,
  normalizeSiteUrl,
  resolveIndexNowKey,
  selectIndexNowPreviewSlugs,
  chunkIndexNowUrls,
} from "@/lib/indexnow";

const siteUrl = "https://adxdls.saop.cc";
const localePrefixes = ["", "/en", "/ja", "/zht", "/id", "/vi", "/ko", "/ms", "/fil"];

describe("indexnow helpers", () => {
  test("preview URLs include all locales, deduplicate slugs and encode route segments", () => {
    const urls = buildIndexNowUrlList(siteUrl, [], ["song a", "song a"]);
    expect(urls.filter((url) => url.includes("/preview/"))).toEqual(
      localePrefixes.map((prefix) => `${siteUrl}${prefix}/preview/song%20a`)
    );
    expect(urls.some((url) => url.includes("?"))).toBe(false);
  });

  test("incremental preview submissions omit unchanged charts and entries without maidata", () => {
    const entries = [{ id: "1", files: { maidata: "maidata.txt" } }, { id: "2", files: { maidata: "maidata.txt" } }, { id: "3", files: { maidata: "" } }];
    expect(selectIndexNowPreviewSlugs(entries, ["2", "3"], false)).toEqual(["2"]);
    expect(selectIndexNowPreviewSlugs(entries, [], true)).toEqual(["1", "2"]);
  });

  test("a newly available preview is a catalog change even without a timestamp change", () => {
    expect(diffChangedSlugs([{ id: "1", files: { maidata: "" } }], [{ id: "1", files: { maidata: "maidata.txt" } }])).toEqual(["1"]);
  });

  test("full submissions are split at the 10000 URL protocol limit without omissions", () => {
    const urls = Array.from({ length: 10001 }, (_, i) => `https://adxdls.saop.cc/preview/${i}`);
    const chunks = chunkIndexNowUrls(urls);
    expect(chunks.map((chunk) => chunk.length)).toEqual([10000, 1]);
    expect(chunks.flat()).toEqual(urls);
    expect(chunkIndexNowUrls([])).toEqual([]);
  });
  test("resolveIndexNowKey falls back to the committed default when unset or blank", () => {
    const fallback = resolveIndexNowKey(undefined);
    expect(fallback).toMatch(/^[a-zA-Z0-9-]{8,}$/);
    expect(resolveIndexNowKey("")).toBe(fallback);
    expect(resolveIndexNowKey("   ")).toBe(fallback);
    expect(resolveIndexNowKey(null)).toBe(fallback);
  });

  test("resolveIndexNowKey trims and prefers an explicit override", () => {
    expect(resolveIndexNowKey(" custom-key ")).toBe("custom-key");
  });

  test("normalizeSiteUrl trims trailing slash and preserves origin", () => {
    expect(normalizeSiteUrl("https://adxdls.saop.cc/")).toBe("https://adxdls.saop.cc");
    expect(normalizeSiteUrl("https://adxdls.saop.cc")).toBe("https://adxdls.saop.cc");
  });

  test("buildIndexNowUrlList expands default, prefixed, and detail routes in stable order", () => {
    const nonHomePaths = [
      "/charts", "/versions", "/changelog", "/music", "/guide", "/community",
      "/links", "/donate", "/about", "/charts/e-1-a", "/charts/e-1-b",
    ];
    expect(buildIndexNowUrlList(siteUrl, ["e-1-a", "e-1-b"])).toEqual(
      localePrefixes.flatMap((prefix) => [
        `${siteUrl}${prefix || "/"}`,
        ...nonHomePaths.map((path) => `${siteUrl}${prefix}${path}`),
      ])
    );
  });

  test("buildIndexNowUrlList deduplicates incoming slugs", () => {
    const urls = buildIndexNowUrlList("https://adxdls.saop.cc", ["e-1-a", "e-1-a"]);

    expect(urls.filter((url) => url === "https://adxdls.saop.cc/charts/e-1-a")).toHaveLength(1);
    expect(urls.filter((url) => url === "https://adxdls.saop.cc/en/charts/e-1-a")).toHaveLength(1);
    expect(urls.filter((url) => url === "https://adxdls.saop.cc/ja/charts/e-1-a")).toHaveLength(1);
  });

  test("buildIndexNowUrlList keeps static routes before detail routes for every locale", () => {
    const urls = buildIndexNowUrlList("https://adxdls.saop.cc", ["e-1-a"]);

    expect(urls.indexOf("https://adxdls.saop.cc/links")).toBeLessThan(
      urls.indexOf("https://adxdls.saop.cc/charts/e-1-a")
    );
    expect(urls.indexOf("https://adxdls.saop.cc/en/links")).toBeLessThan(
      urls.indexOf("https://adxdls.saop.cc/en/charts/e-1-a")
    );
    expect(urls.indexOf("https://adxdls.saop.cc/ja/links")).toBeLessThan(
      urls.indexOf("https://adxdls.saop.cc/ja/charts/e-1-a")
    );
  });

  test("diffChangedSlugs reports nothing when the catalog is unchanged", () => {
    const entries = [
      { id: "100", slug: "100", imported_at: "2026-07-13T00:00:00Z" },
      { id: "101", slug: "101", imported_at: "2026-07-13T00:00:00Z" },
    ];

    expect(diffChangedSlugs(entries, entries)).toEqual([]);
  });

  test("diffChangedSlugs reports entries whose imported_at was restamped", () => {
    const previous = [
      { id: "100", slug: "100", imported_at: "2026-07-13T00:00:00Z" },
      { id: "101", slug: "101", imported_at: "2026-07-13T00:00:00Z" },
    ];
    const current = [
      { id: "100", slug: "100", imported_at: "2026-07-16T00:00:00Z" },
      { id: "101", slug: "101", imported_at: "2026-07-13T00:00:00Z" },
    ];

    expect(diffChangedSlugs(previous, current)).toEqual(["100"]);
  });

  test("diffChangedSlugs reports newly added entries", () => {
    const previous = [{ id: "100", slug: "100", imported_at: "2026-07-13T00:00:00Z" }];
    const current = [
      { id: "100", slug: "100", imported_at: "2026-07-13T00:00:00Z" },
      { id: "102", slug: "102", imported_at: "2026-07-16T00:00:00Z" },
    ];

    expect(diffChangedSlugs(previous, current)).toEqual(["102"]);
  });

  test("diffChangedSlugs reports an entry whose slug moved even if imported_at held", () => {
    const previous = [{ id: "100", slug: "100", imported_at: "2026-07-13T00:00:00Z" }];
    const current = [{ id: "100", slug: "100-renamed", imported_at: "2026-07-13T00:00:00Z" }];

    expect(diffChangedSlugs(previous, current)).toEqual(["100-renamed"]);
  });

  test("diffChangedSlugs ignores removed entries — their URLs are already gone", () => {
    const previous = [
      { id: "100", slug: "100", imported_at: "2026-07-13T00:00:00Z" },
      { id: "101", slug: "101", imported_at: "2026-07-13T00:00:00Z" },
    ];
    const current = [{ id: "100", slug: "100", imported_at: "2026-07-13T00:00:00Z" }];

    expect(diffChangedSlugs(previous, current)).toEqual([]);
  });

  test("diffChangedSlugs falls back to the entry id when an entry has no slug", () => {
    const previous = [{ id: "100", imported_at: "2026-07-13T00:00:00Z" }];
    const current = [{ id: "100", imported_at: "2026-07-16T00:00:00Z" }];

    expect(diffChangedSlugs(previous, current)).toEqual(["100"]);
  });

  test("diffChangedSlugs treats a first-time imported_at as a change", () => {
    const previous = [{ id: "100", slug: "100" }];
    const current = [{ id: "100", slug: "100", imported_at: "2026-07-16T00:00:00Z" }];

    expect(diffChangedSlugs(previous, current)).toEqual(["100"]);
  });

  test("buildIndexNowKeyLocation points to the public key file", () => {
    expect(buildIndexNowKeyLocation("https://adxdls.saop.cc", "abc123")).toBe(
      "https://adxdls.saop.cc/indexnow-abc123.txt"
    );
  });

  test("buildIndexNowPayload derives host and keyLocation from the site URL", () => {
    expect(
      buildIndexNowPayload({
        siteUrl: "https://adxdls.saop.cc/",
        key: "abc123",
        urlList: ["https://adxdls.saop.cc/", "https://adxdls.saop.cc/charts"],
      })
    ).toEqual({
      host: "adxdls.saop.cc",
      key: "abc123",
      keyLocation: "https://adxdls.saop.cc/indexnow-abc123.txt",
      urlList: ["https://adxdls.saop.cc/", "https://adxdls.saop.cc/charts"],
    });
  });

  test("buildIndexNowPayload rejects a URL list from a different host", () => {
    expect(() =>
      buildIndexNowPayload({
        siteUrl: "https://adxdls.saop.cc",
        key: "abc123",
        urlList: ["https://example.com/charts"],
      })
    ).toThrow("must belong to host adxdls.saop.cc");
  });

  test("assertValidIndexNowConfig rejects empty site URL and key", () => {
    expect(() => assertValidIndexNowConfig({ siteUrl: "", key: "abc123" })).toThrow(
      "INDEXNOW_SITE_URL is required"
    );
    expect(() =>
      assertValidIndexNowConfig({ siteUrl: "https://adxdls.saop.cc", key: "" })
    ).toThrow("INDEXNOW_KEY is required");
  });

  test("getOptionalIndexNowConfig returns null when site URL or key is missing", () => {
    expect(getOptionalIndexNowConfig({ siteUrl: "", key: "abc123" })).toBeNull();
    expect(getOptionalIndexNowConfig({ siteUrl: "https://adxdls.saop.cc", key: "" })).toBeNull();
  });

  test("getOptionalIndexNowConfig returns normalized config when both values are present", () => {
    expect(
      getOptionalIndexNowConfig({
        siteUrl: " https://adxdls.saop.cc/ ",
        key: " abc123 ",
      })
    ).toEqual({
      siteUrl: "https://adxdls.saop.cc",
      key: "abc123",
    });
  });
});

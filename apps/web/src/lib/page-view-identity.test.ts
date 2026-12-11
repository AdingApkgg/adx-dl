import { expect, test } from "bun:test";

import { buildPageViewReferer } from "./page-view-identity";

test("all language variants use the existing primary-host chart counter", () => {
  for (const prefix of ["", "/en", "/ja", "/zht", "/id", "/vi", "/ko", "/ms", "/fil"]) {
    expect(buildPageViewReferer(`${prefix}/charts/10`)).toBe("https://adxdls.saop.cc/charts/10");
  }
});

test("localized home links and navigation parameters do not create new counters", () => {
  expect(buildPageViewReferer("/ja")).toBe("https://adxdls.saop.cc/");
  expect(buildPageViewReferer("/zht/guide?source=language#install")).toBe("https://adxdls.saop.cc/guide");
  expect(buildPageViewReferer("/preview/10")).toBe("https://adxdls.saop.cc/preview/10");
});

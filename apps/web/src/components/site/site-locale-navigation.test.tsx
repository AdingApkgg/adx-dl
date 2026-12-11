import { spawnSync } from "node:child_process";
import { expect, test } from "bun:test";

const siteUrls = {
  zh: "https://zh.example.test",
  en: "https://en.example.test",
  ja: "https://ja.example.test",
  zht: "https://zht.example.test",
  id: "https://id.example.test",
  vi: "https://vi.example.test",
  ko: "https://ko.example.test",
  ms: "https://ms.example.test",
  fil: "https://fil.example.test",
};

function renderSettings(deploymentLocale: string): string {
  const result = spawnSync(process.execPath, ["-e", `
    import React from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import { getDictionary } from "@/lib/i18n";
    import { SiteSettingsContent } from "@/components/site/site-settings-panel";
    console.log(renderToStaticMarkup(React.createElement(SiteSettingsContent, {
      locale: "en",
      pathname: ${JSON.stringify(deploymentLocale ? "/charts/song-3" : "/en/charts/song-3")},
      dictionary: getDictionary("en"),
    })));
  `], {
    cwd: new URL("../../../", import.meta.url),
    env: {
      ...process.env,
      NEXT_PUBLIC_INOTE_LOCALE: deploymentLocale,
      NEXT_PUBLIC_INOTE_SITE_URLS: deploymentLocale ? JSON.stringify(siteUrls) : "",
    },
  });
  expect(result.stderr.toString()).toBe("");
  expect(result.status).toBe(0);
  return result.stdout.toString();
}

test("the deployed settings picker links to other origins without externalizing local links", () => {
  const html = renderSettings("en");
  for (const [locale, origin] of Object.entries(siteUrls)) {
    const path = "/charts/song-3";
    expect(html).toContain(`href="${locale === "en" ? path : `${origin}${path}`}"`);
  }
  expect(html).toContain('href="/live2d"');
});

test("the unified settings picker keeps all language links relative", () => {
  const html = renderSettings("");
  for (const locale of Object.keys(siteUrls)) {
    const prefix = locale === "zh" ? "" : `/${locale}`;
    expect(html).toContain(`href="${prefix}/charts/song-3"`);
  }
});

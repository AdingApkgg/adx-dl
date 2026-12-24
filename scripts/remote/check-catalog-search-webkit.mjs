// Run on the Linux build host with a matching Playwright/WebKit installation.
// Drives the catalog search box on /charts and the hero box on the home page
// from the server-rendered HTML (before the app scripts load) through hydration.
// WebKit touch emulation exercises the event order, not a native iPad keyboard.
// Only the origin under test is served; every other request is blocked.
import assert from "node:assert/strict";

assert.equal(process.platform, "linux");
const { webkit } = await import(process.env.ASTRODX_PLAYWRIGHT_PATH || "playwright");
const origin = process.env.ASTRODX_PREVIEW_ORIGIN || "https://adxdls.saop.cc";
const chartsPath = "/charts";
// Direct by default; set ASTRODX_BROWSER_PROXY where the host needs one.
const proxy = process.env.ASTRODX_BROWSER_PROXY;
// Optional replacement launcher for the bundled WebKit MiniBrowser (see the header comment
// of this script for why a host may need one).
const executablePath = process.env.ASTRODX_WEBKIT_EXECUTABLE || undefined;
const browser = await webkit.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
  ...(proxy ? { proxy: { server: proxy, bypass: "localhost,127.0.0.1" } } : {}),
});
try {
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 820, height: 1180 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(20000);
  const cards = page.locator("[data-chart-card]");
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== "GET" || url.pathname.startsWith("/_s/")) {
      return route.abort();
    }
    return route.continue();
  });

  // Each scenario starts on the static HTML: the app scripts are held until
  // text has been typed, as on a slow link or while the iPad keyboard is up.
  const scripts = "**/_next/static/**/*.js*";
  let gate = Promise.withResolvers();
  let held = 0;
  await page.route(scripts, async (route) => {
    held++;
    await gate.promise;
    await route.fallback();
  });
  const openStatic = async (path) => {
    held = 0;
    await page.goto(`${origin}${path}`, { waitUntil: "commit", timeout: 90000 });
  };
  const isChartsUrl = (url, query) =>
    url.pathname.replace(/\/$/, "") === chartsPath && url.searchParams.get("q") === query;

  // Catalog box: a query typed before hydration becomes the search, and the
  // page parameter it replaces is dropped rather than restoring page 2.
  const input = page.locator("input[data-catalog-search]");
  await openStatic(`${chartsPath}?page=2`);
  await input.fill("PANDORA");
  assert.ok(held > 0, "Expected to hold the app scripts");
  gate.resolve();
  await page.waitForLoadState("domcontentloaded", { timeout: 90000 });

  async function expectSearch(query, pattern) {
    await page.waitForURL((url) => isChartsUrl(url, query) && !url.searchParams.has("page"));
    assert.equal(await input.inputValue(), query ?? "");
    if (pattern) {
      await cards.filter({ hasText: pattern }).first().waitFor();
    } else if (query) {
      await cards.first().waitFor({ state: "detached" });
    } else {
      await cards.nth(2).waitFor();
    }
    console.log(query ?? "cleared", await cards.count());
  }
  await expectSearch("PANDORA", /PANDORA PARADOXXX/i);
  await input.tap();
  await input.fill("");
  await page.keyboard.insertText("潘多拉");
  await expectSearch("潘多拉", /AFTER PANDORA/i);
  await input.fill("no-such-chart-7c493d");
  await input.press("Enter");
  await expectSearch("no-such-chart-7c493d");

  async function compose(text, complete) {
    await input.evaluate((element, { text, complete }) => {
      element.focus();
      element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      // Use the native setter so React observes a browser edit.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, text);
      element.dispatchEvent(new InputEvent("input", {
        bubbles: true, data: text, inputType: "insertCompositionText", isComposing: true,
      }));
      if (complete) element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: text }));
    }, { text, complete });
  }
  await compose("东方", true);
  await expectSearch("东方", /Grip & Break down/i);
  // Dismissing the iPad keyboard can end the edit without compositionend:
  // the buffer stays out of the results, then blur commits it.
  await compose("PANDORA", false);
  await page.waitForTimeout(350);
  assert.equal(new URL(page.url()).searchParams.get("q"), "东方");
  await input.blur();
  await expectSearch("PANDORA", /PANDORA PARADOXXX/i);
  // Typing after the lost compositionend must not stay blocked.
  await compose("dong", false);
  await input.fill("潘多拉");
  await expectSearch("潘多拉", /AFTER PANDORA/i);
  await page.locator('form[role="search"] button[type="button"]').tap();
  await expectSearch(null);
  console.log("catalog search passed");

  // Home hero box: text typed before hydration is the query Enter sends.
  const hero = page.locator('form[role="search"] input[name="q"]');
  gate = Promise.withResolvers();
  await openStatic("/");
  await hero.fill("PANDORA");
  assert.ok(held > 0, "Expected to hold the app scripts");
  gate.resolve();
  await page.waitForLoadState("domcontentloaded", { timeout: 90000 });
  await page.waitForFunction(() => {
    const element = document.querySelector('form[role="search"] input[name="q"]');
    return element && Object.keys(element).some((key) => key.startsWith("__reactProps"));
  });
  assert.equal(await hero.inputValue(), "PANDORA");
  await hero.press("Enter");
  await page.waitForURL((url) => isChartsUrl(url, "PANDORA"));
  await cards.filter({ hasText: /PANDORA PARADOXXX/i }).first().waitFor();
  console.log("home search passed");

  assert.deepEqual(errors, []);
  console.log("WebKit", browser.version(), "catalog search checks passed");
} finally {
  await browser.close();
}

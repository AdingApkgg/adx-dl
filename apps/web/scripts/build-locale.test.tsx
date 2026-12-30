import { afterEach, expect, test } from "bun:test";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

import GlobalError from "@/app/global-error";
import GlobalNotFound from "@/app/not-found";
import AboutPage from "@/app/(default)/about/page";
import ChartLoading from "@/app/(default)/charts/loading";
import ChartDetailLoading from "@/app/(default)/charts/[slug]/loading";
import RootLayout from "@/app/(default)/layout";
import Loading from "@/app/(default)/loading";
import Offline from "@/app/(default)/offline/page";
import { GET as manifest } from "@/app/(default)/site.webmanifest/route";
import VersionLoading from "@/app/(default)/versions/loading";
import { generatePrefixedLocaleParams } from "@/app/[locale]/route-locale";
import { getDictionary, getHtmlLang, locales, prefixedLocales } from "@/lib/i18n";

import { buildLocale, stageLocaleProject } from "./build-locale";
import { prepareStaticPages } from "./static-pages";

const appDir = join(import.meta.dirname, "..");
const originalLocale = process.env.NEXT_PUBLIC_INOTE_LOCALE;
const scratchDirs: string[] = [];

afterEach(async () => {
  if (originalLocale === undefined) delete process.env.NEXT_PUBLIC_INOTE_LOCALE;
  else process.env.NEXT_PUBLIC_INOTE_LOCALE = originalLocale;
  for (const dir of scratchDirs.splice(0)) await rm(dir, { recursive: true });
});

async function scratch() {
  const dir = await mkdtemp(join(tmpdir(), "inote-locale-test-"));
  scratchDirs.push(dir);
  return dir;
}

async function exists(dir: string, path: string) {
  return access(join(dir, path)).then(() => true, () => false);
}

test("staging includes only unprefixed content and root infrastructure", async () => {
  const stage = join(await scratch(), "stage");
  await stageLocaleProject(appDir, stage);
  for (const file of [
    "src/app/layout.tsx",
    "src/app/not-found.tsx",
    "src/app/icon.png",
    "src/app/favicon.ico",
    "src/app/robots.ts",
    "src/app/feed.xml/route.ts",
    "src/app/sitemap.xml/route.ts",
    "src/app/(default)/page.tsx",
    "src/app/(default)/charts/[slug]/page.tsx",
    "src/app/(default)/preview/[slug]/page.tsx",
    "src/app/(default)/versions/[version]/page.tsx",
    "src/app/(default)/offline/page.tsx",
    "src/app/(default)/charts/aliases.json/route.ts",
    "src/app/(default)/charts/search-index.json/route.ts",
    "src/app/(default)/charts/slugs.json/route.ts",
    "src/app/(default)/charts/specs.json/route.ts",
    "src/app/(default)/library/catalog.json/route.ts",
    "src/app/(default)/music/playlists.json/route.ts",
    "src/app/(default)/versions/specs.json/route.ts",
    "src/app/(default)/site.webmanifest/route.ts",
    "public/sw.js",
  ]) expect(await exists(stage, file)).toBe(true);

  expect(await exists(stage, "src/app/[locale]")).toBe(false);
  for (const route of ["", "charts/", "charts/[slug]/", "versions/"]) {
    const path = `src/app/(default)/${route}loading.tsx`;
    expect(await exists(appDir, path)).toBe(true);
    expect(await exists(stage, path)).toBe(false);
  }
  expect(await exists(stage, "src/app/localized-routes.test.tsx")).toBe(false);
  expect(await exists(stage, "public/CNAME")).toBe(false);
  expect(await exists(stage, ".next")).toBe(false);
  expect(await exists(appDir, "src/app/[locale]/page.tsx")).toBe(true);
}, 30_000);

test("static pages boot before blocking CSS and only exported chart IDs get slash aliases", async () => {
  const out = await scratch();
  const head = '<html lang="ja"><head><meta charset="utf-8"><title>譜面</title>';
  const css = '<link rel="stylesheet" href="/app.css"><link rel="canonical" href="/charts/10">';
  const init = '<script id="theme-init">window.booted=true;</script>';
  const body = "</head><body>初音ミク 🎶</body></html>";
  await mkdir(join(out, "charts/10"), { recursive: true });
  await mkdir(join(out, "preview"));
  for (const file of ["index.html", "charts/10.html", "charts/0120.html", "charts/info.html", "preview/10.html"]) {
    await writeFile(join(out, file), head + css + init + body);
  }
  await writeFile(join(out, "charts/10/__next.txt"), "route payload");
  await writeFile(join(out, "404.html"), "no theme");
  await prepareStaticPages(out, "ja");
  for (const file of ["index.html", "charts/10.html", "preview/10.html"]) {
    expect(await readFile(join(out, file), "utf8")).toBe(head + init + css + body);
  }
  for (const id of ["10", "0120"]) {
    const html = await readFile(join(out, "charts", id, "index.html"), "utf8");
    expect(html).toContain(`rel="canonical" href="/charts/${id}"`);
    expect(html).toContain(`location.replace("/charts/${id}.html"+location.search+location.hash)`);
    expect(html).toContain('<html lang="ja">');
    expect(html).toContain("<noscript>");
    expect(html).toContain("JavaScript を有効にして");
    expect(html).not.toContain('http-equiv="refresh"');
    expect(html).not.toContain("<a ");
    expect(html.indexOf("backgroundColor")).toBeLessThan(html.indexOf("location.replace"));
  }
  expect(await readFile(join(out, "404.html"), "utf8")).toBe("no theme");
  expect(await readFile(join(out, "charts/10/__next.txt"), "utf8")).toBe("route payload");
  expect(await exists(out, "preview/10/index.html")).toBe(false);
  expect(await exists(out, "charts/info/index.html")).toBe(false);
  await expect(prepareStaticPages(out, "ja")).rejects.toThrow("EEXIST");
});

test("root layout, first 404 render, loading and manifest use the deployment locale", async () => {
  for (const locale of locales) {
    process.env.NEXT_PUBLIC_INOTE_LOCALE = locale;
    const lang = getHtmlLang(locale);
    const dictionary = getDictionary(locale);
    const layout = await RootLayout({ children: null });
    expect(layout.props).toMatchObject({ lang, locale });
    const notFound = GlobalNotFound();
    expect(notFound.props).toMatchObject({ lang, locale, deriveLocaleFromPath: false });
    expect(notFound.props.children.props).toMatchObject({ locale, deriveLocaleFromPath: false });
    expect(AboutPage().props.locale).toBe(locale);
    for (const Boundary of [Loading, ChartLoading, ChartDetailLoading, VersionLoading]) {
      expect(renderToStaticMarkup(<Boundary />)).toContain(dictionary.statusPage.loading);
    }
    expect(await manifest().json()).toMatchObject({ lang, name: dictionary.siteName });
  }
});

test("offline and global error are localized on first render (legacy 404 still derives its locale)", () => {
  process.env.NEXT_PUBLIC_INOTE_LOCALE = "ja";
  expect(renderToStaticMarkup(<Offline />)).toContain(getDictionary("ja").offline.title);
  const errorHtml = renderToStaticMarkup(<GlobalError error={new Error("test")} reset={() => {}} />);
  expect(errorHtml).toContain('<html lang="ja"');
  expect(errorHtml).toContain(getDictionary("ja").errorPage.title);

  delete process.env.NEXT_PUBLIC_INOTE_LOCALE;
  expect(GlobalNotFound().props).toMatchObject({ lang: "zh-CN", locale: "zh", deriveLocaleFromPath: true });
  expect(generatePrefixedLocaleParams()).toEqual(prefixedLocales.map((locale) => ({ locale })));
});

test("build requires a real locale and refuses to overwrite an existing artifact", async () => {
  const fixture = await scratch();
  const app = join(fixture, "apps", "web");
  const sentinel = join(app, "out", "index.html");
  await mkdir(dirname(sentinel), { recursive: true });
  await writeFile(sentinel, "untouched");
  await expect(buildLocale(app, "")).rejects.toThrow("NEXT_PUBLIC_INOTE_LOCALE");
  await expect(buildLocale(app, "en-US")).rejects.toThrow("NEXT_PUBLIC_INOTE_LOCALE");
  await expect(buildLocale(app, "en")).rejects.toThrow("already exists");
  expect(await readFile(sentinel, "utf8")).toBe("untouched");
});

async function buildFixture(succeed: boolean) {
  const apps = join(await scratch(), "apps");
  const app = join(apps, "web");
  for (const directory of ["content", "src", "public", "node_modules", ".next"]) {
    await mkdir(join(app, directory), { recursive: true });
  }
  for (const [file, contents] of Object.entries({
    "package.json": JSON.stringify({ scripts: { build: "bun run next.config.ts" } }),
    "next.config.ts": `
import { mkdir, writeFile } from "node:fs/promises";
await mkdir("out");
await writeFile("out/index.html", process.env.NEXT_PUBLIC_INOTE_LOCALE ?? "missing");
process.exit(${succeed ? 0 : 42});`,
    "postcss.config.mjs": "",
    "tsconfig.json": "{}",
    ".next/sentinel": "untouched",
  })) {
    await writeFile(join(app, file), contents);
  }
  return { app, apps };
}

test("only a successful isolated build promotes its artifact to the original app", async () => {
  const { app, apps } = await buildFixture(true);
  const output = await buildLocale(app, "ja");
  expect(output).toBe(join(app, "out"));
  expect(await readFile(join(output, "index.html"), "utf8")).toBe("ja");
  expect(await exists(output, ".nojekyll")).toBe(true);
  expect(await readFile(join(app, ".next/sentinel"), "utf8")).toBe("untouched");
  expect(await readdir(apps)).toEqual(["web"]);
});

test("a failed isolated build never touches output or leaves a staging directory", async () => {
  const { app, apps } = await buildFixture(false);
  await expect(buildLocale(app, "en")).rejects.toThrow("Next build failed for en (42)");
  expect(await exists(app, "out")).toBe(false);
  expect(await readFile(join(app, ".next/sentinel"), "utf8")).toBe("untouched");
  expect(await readdir(apps)).toEqual(["web"]);
});

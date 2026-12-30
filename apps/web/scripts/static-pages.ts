import { mkdir, open, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { themeBootScript } from "@astrodx/ui/theme";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JavaScriptRequired } from "../src/components/site/javascript-required";
import { getHtmlLang, type Locale } from "../src/lib/i18n";
import { initialCanvasScript } from "../src/lib/initial-canvas";

const aliasBoot = themeBootScript({ storageFallback: "system", colorSchemeOnly: true }) + initialCanvasScript;

// React puts stylesheets ahead of user-authored head children. A synchronous
// script after those links has to wait for CSS, even on a cold visit. Move
// just the existing tag, leaving the body and serialized React data untouched.
async function prioritizeTheme(file: string) {
  const page = await open(file, "r+");
  try {
    const head = Buffer.alloc(32 * 1024);
    const { bytesRead } = await page.read(head, 0, head.length, 0);
    const end = head.indexOf("</head>");
    const html = head.subarray(0, end === -1 ? bytesRead : end);
    const css = html.indexOf('<link rel="stylesheet"');
    const start = html.indexOf('<script id="theme-init">');
    if (css === -1 || start <= css) return;
    const close = html.indexOf("</script>", start);
    if (close === -1) throw new Error(`Incomplete theme script in ${file}`);
    const reordered = Buffer.concat([html.subarray(start, close + 9), html.subarray(css, start)]);
    const { bytesWritten } = await page.write(reordered, 0, reordered.length, css);
    if (bytesWritten !== reordered.length) throw new Error(`Incomplete head write in ${file}`);
  } finally {
    await page.close();
  }
}

// A slash URL needs an index on GitHub Pages. Going straight to the real
// HTML file avoids a directory redirect loop. The document then cleans its URL.
function chartAlias(id: string, lang: string, notice: string) {
  const path = `/charts/${id}`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>iNote</title><link rel="canonical" href="${path}">
<script>${aliasBoot}location.replace("${path}.html"+location.search+location.hash)</script>
</head><body>${notice}</body></html>`;
}

export async function prepareStaticPages(artifact: string, locale: Locale) {
  const charts = join(artifact, "charts");
  const notice = renderToStaticMarkup(createElement(JavaScriptRequired, { locale }));
  const lang = getHtmlLang(locale);
  for (const entry of await readdir(artifact, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
    await prioritizeTheme(join(entry.parentPath, entry.name));
    if (entry.parentPath !== charts) continue;
    const id = /^([0-9]+)\.html$/.exec(entry.name)?.[1];
    if (!id) continue;
    const dir = join(charts, id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "index.html"), chartAlias(id, lang, notice), { flag: "wx" });
  }
}

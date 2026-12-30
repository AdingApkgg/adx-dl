import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";

// A self-contained file usable from file:// with networking turned off.
// The reader shares the actual parser and the round-trip test with the site.
export function buildOfflineReader(webDir: string) {
  const script = buildSync({
    entryPoints: [join(webDir, "src/lib/chart-export/offline.ts")],
    bundle: true, platform: "browser", format: "iife", target: "es2022",
    write: false, minify: true, legalComments: "none",
  }).outputFiles[0].text;
  const html = `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>iNote · MA2 / MA2X → Simai</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:light dark;font:16px/1.6 system-ui,sans-serif}
body{margin:0;background:light-dark(#f1f6f6,#101719);color:light-dark(#1a3539,#d9efef)}
main{max-width:34rem;margin:10vh auto;padding:clamp(1.2rem,5vw,2.5rem)}
b{color:light-dark(#006972,#7cd9df)}
h1{margin:.4rem 0 1.5rem;font-size:clamp(1.45rem,5vw,2rem);letter-spacing:-.035em}
input[type=file]{width:100%;font-size:.93rem;margin:.5rem 0;padding:1rem;border:1px dashed #829d9f;border-radius:1rem}
input[type=checkbox]{margin:0 .65rem 0 0;accent-color:#006972}
label:not([hidden]){display:block;cursor:pointer;padding:.5rem 0}
a,input::file-selector-button{padding:.65rem 1rem;border:none;border-radius:2rem;background:#006972;color:#fff;font-weight:600;text-decoration:none;cursor:pointer}
output,footer{display:block;overflow-wrap:anywhere;margin:1rem 0 1.7rem}
footer{opacity:.78;font-size:.875rem;margin-top:2rem}
</style>
<main><b>iNote</b><h1>MA2 / MA2X → Simai</h1>
<label><p></p><input type="file" accept=".ma2,.ma2x"></label>
<label hidden><input type="checkbox"><span></span></label>
<output aria-live="polite"></output><a download="maidata.txt" hidden></a><footer></footer>
</main><script>${script.replace(/<\/script/gi, "<\\/script")}</script></html>`;
  const name = `reader-${createHash("sha256").update(html).digest("hex")}.html`;
  writeFileSync(join(webDir, "public", "chart-shards", name), html);
  return `/chart-shards/${name}`;
}

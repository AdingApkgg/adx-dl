import { ACCENT_STORAGE_KEY, themeBootScript, THEME_STORAGE_KEY } from "@astrodx/ui/theme";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server.edge";

import { NonceContext } from "../lib/nonce";
import { ThemeBootScript } from "./theme-boot-script";

function readScript(html: string) {
  const scripts: { id: string | null; nonce: string | null; source: string }[] = [];
  new HTMLRewriter().on("script", {
    element(element) { scripts.push({ id: element.getAttribute("id"), nonce: element.getAttribute("nonce"), source: "" }); },
    text(chunk) { scripts[scripts.length - 1]!.source += chunk.text; },
  }).transform(html);
  expect(scripts).toHaveLength(1);
  return scripts[0]!;
}

describe("防闪烁脚本", () => {
  // 服务端入口把本次请求的 nonce 放进 NonceContext（和交给 <ServerRouter> 的是同一个）；CSP 只放行带它的内联脚本。
  test("带着本次请求的 nonce，先执行共享主题脚本，再同步 Kumo 主题", () => {
    const script = readScript(renderToStaticMarkup(
      <NonceContext value="nonce-for-test">
        <ThemeBootScript />
      </NonceContext>
    ));

    expect(script.id).toBe("theme-init");
    expect(script.nonce).toBe("nonce-for-test");
    expect(script.source).toStartWith(themeBootScript());
    expect(script.source).not.toContain("<");
  });

  test("没有 nonce 时（浏览器里 hydrate）不输出 nonce 属性，脚本内容不变", () => {
    const script = readScript(renderToStaticMarkup(<ThemeBootScript />));
    const withNonce = readScript(renderToStaticMarkup(<NonceContext value="other-nonce"><ThemeBootScript /></NonceContext>));
    expect(script.id).toBe("theme-init");
    expect(script.nonce).toBeNull();
    expect(script.source).toBe(withNonce.source);
  });

  test.each([
    { storedTheme: "light", prefersDark: true, dark: false },
    { storedTheme: "dark", prefersDark: false, dark: true },
    { storedTheme: "system", prefersDark: true, dark: true },
    { storedTheme: "system", prefersDark: false, dark: false },
    { storedTheme: undefined, prefersDark: false, dark: false },
    { storedTheme: "unknown", prefersDark: true, dark: true },
    { storedTheme: "light", prefersDark: false, storageThrows: true, dark: true },
  ])("首次绘制前同步 Kumo data-mode：%j", ({ storedTheme, prefersDark, storageThrows = false, dark }) => {
    const { source } = readScript(renderToStaticMarkup(<ThemeBootScript />));
    const classes = new Set(["dark"]);
    const attributes = new Set(["data-reduced-motion"]);
    const dataset: Record<string, string> = {};
    const style: { colorScheme?: string } = {};
    const documentElement = {
      classList: {
        add: (name: string) => classes.add(name),
        contains: (name: string) => classes.has(name),
        toggle: (name: string, force: boolean) => force ? classes.add(name) : classes.delete(name),
      },
      style,
      dataset,
      toggleAttribute: (name: string, force: boolean) => force ? attributes.add(name) : attributes.delete(name),
    };
    const stored: Record<string, string | undefined> = { [THEME_STORAGE_KEY]: storedTheme, [ACCENT_STORAGE_KEY]: "violet" };
    const localStorage = {
      getItem(key: string) {
        if (storageThrows) throw new Error("storage is disabled");
        return stored[key] ?? null;
      },
    };
    const window = { matchMedia: (query: string) => ({ matches: query.includes("reduced-motion") ? false : prefersDark }) };

    new Function("document", "localStorage", "window", source)({ documentElement }, localStorage, window);

    expect(classes.has("dark")).toBe(dark);
    expect(style.colorScheme).toBe(!storageThrows && storedTheme === "light" ? "only light" : dark ? "dark" : "light");
    expect(dataset.theme).toBe("kumo");
    expect(dataset.mode).toBe(dark ? "dark" : "light");
    expect(dataset.accent).toBe(storageThrows ? "blue" : "violet");
    expect(dataset.motion).toBe("system");
    expect(attributes.has("data-reduced-motion")).toBe(false);
  });
});

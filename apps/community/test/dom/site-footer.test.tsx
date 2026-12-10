import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { test, expect } from "vitest";

import { SiteFooter } from "@/client/components/site-footer";

for (const [path, support] of [
  ["/", "本站的 AI 开发资源由 AWMC 强力支持"],
  ["/en/", "AI development resources for this site are generously supported by AWMC."],
  ["/ja/", "本サイトの AI 開発リソースは AWMC に強力にサポートされています。"],
]) {
  test(`${path} 页脚显示 AI 开发支持说明，AWMC 链接到社区论坛`, () => {
    window.history.replaceState(null, "", path);
    render(<MemoryRouter initialEntries={[path]}><SiteFooter /></MemoryRouter>);

    const link = screen.getByRole("link", { name: "AWMC" });
    expect(link.getAttribute("href")).toBe("https://bbs.wmc.pub/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.closest("p")?.textContent).toBe(support);
    expect(screen.getByRole("contentinfo")).toBeTruthy();
    expect(screen.getByRole("navigation").querySelectorAll("a")).toHaveLength(4);
  });
}

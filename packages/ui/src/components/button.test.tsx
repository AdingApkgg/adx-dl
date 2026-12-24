import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { Button } from "./button";

describe("Button", () => {
  test("renders a real button with variant classes and no hidden initial styles", () => {
    const html = renderToStaticMarkup(
      <Button variant="outline" size="sm">
        下载
      </Button>
    );
    expect(html).toContain("<button");
    expect(html).toContain('type="button"');
    expect(html).toContain('data-slot="button"');
    expect(html).toContain('data-variant="outline"');
    expect(html).toContain("下载");
    // Press physics are gesture-only: nothing may serialize opacity/transform
    // into the static HTML.
    expect(html).not.toContain("opacity:0");
    expect(html).not.toContain("transform:");
  });

  test("render composes a link without nesting a button or changing its role", () => {
    const html = renderToStaticMarkup(
      <Button nativeButton={false} role="link" render={<a href="https://example.com/charts" />}>谱面</Button>
    );
    expect(html).toContain("<a");
    expect(html).toContain('role="link"');
    expect(html).toContain('data-motion-press="css"');
    expect(html).not.toContain("<button");
    expect(html).toContain('href="https://example.com/charts"');
    expect(html).toContain('data-slot="button"');
  });

  test("a composed trigger keeps the button's interaction target and accepts density overrides", () => {
    render(
      <>
        <Button>Save</Button>
        <Button data-slot="sheet-trigger" size="icon" className="size-8 shadow-none" aria-label="Settings" />
      </>
    );
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.classList.contains("shadow-md2-2")).toBe(true);
    expect(save.classList.contains("min-w-16")).toBe(true);
    const settings = screen.getByRole("button", { name: "Settings" });
    expect(settings.hasAttribute("data-button")).toBe(true);
    expect(settings.getAttribute("data-slot")).toBe("sheet-trigger");
    expect(settings.classList.contains("rounded-full")).toBe(true);
    expect(settings.classList.contains("size-8")).toBe(true);
    expect(settings.classList.contains("size-10")).toBe(false);
    expect(settings.classList.contains("shadow-md2-2")).toBe(false);
  });

  test("keyboard activation skips disabled controls and fires exactly once per press", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <>
        <Button disabled onClick={onClick}>Unavailable</Button>
        <Button variant="ghost" onClick={onClick}>Continue</Button>
      </>
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Continue" }));
    await user.keyboard("{Enter} ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});

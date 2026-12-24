import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

function tabs(variant?: "default" | "line", orientation?: "vertical" | "horizontal") {
  return (
    <Tabs defaultValue="a" orientation={orientation}>
      <TabsList variant={variant}>
        <TabsTrigger value="a">难度</TabsTrigger>
        <TabsTrigger value="b">谱面</TabsTrigger>
      </TabsList>
      <TabsContent value="a">A 内容</TabsContent>
      <TabsContent value="b">B 内容</TabsContent>
    </Tabs>
  );
}

describe("Tabs", () => {
  test("only the active trigger hosts the sliding indicator, visible in SSR HTML", () => {
    const html = renderToStaticMarkup(tabs());
    // The active underline must be prerendered (initial={false}): exactly one
    // indicator, and never with a hidden initial state.
    const indicatorMatches = html.match(/data-slot="tabs-indicator"/g) ?? [];
    expect(indicatorMatches.length).toBe(1);
    expect(html).toContain('data-slot="tabs-indicator" data-variant="default"');
    expect(html).not.toContain("opacity:0");
    // Labels and roles survive the wrapping.
    expect(html).toContain('role="tablist"');
    expect(html).toContain("难度");
    expect(html).toContain("谱面");
    expect(html).toContain("A 内容");
  });

  test("line variant keeps its indicator on the transparent tab strip", () => {
    const html = renderToStaticMarkup(tabs("line"));
    expect(html).toContain('data-slot="tabs-indicator" data-variant="line"');
    expect(html).not.toContain('data-slot="tabs-indicator" data-variant="default"');
  });

  test.each([
    ["horizontal", "{ArrowRight}"],
    ["vertical", "{ArrowDown}"],
  ] as const)("%s arrow navigation selects a tab and moves its indicator", async (orientation, key) => {
    const user = userEvent.setup();
    render(tabs("line", orientation));
    const first = screen.getByRole("tab", { name: "难度" });
    const next = screen.getByRole("tab", { name: "谱面" });
    await user.click(first);
    await user.keyboard(key);
    await waitFor(() => expect(document.activeElement).toBe(next));
    expect(next.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toBe("B 内容");
    expect(first.querySelector('[data-slot="tabs-indicator"]')).toBeNull();
    expect(next.querySelector('[data-slot="tabs-indicator"]')).toBeTruthy();
  });
});

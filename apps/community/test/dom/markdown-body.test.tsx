import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { DiscussionBody, MarkdownBody } from "@/client/components/markdown-body";

test("renders common rich formatting without turning HTML or untrusted URLs into interactive content", () => {
  const { container } = render(<MarkdownBody body={
    "## Heading\n\n**bold** *italic* ~~strike~~ and `code`\n\n[open](/charts/42) [bad](javascript:alert%281%29)\n\n![photo](https://example.test/tracker.png)\n\n<script>alert(1)</script>"
  } />);
  expect(screen.getByRole("heading", { name: "Heading" })).toBeTruthy();
  expect(screen.getByText("bold").tagName).toBe("STRONG");
  expect(screen.getByText("italic").tagName).toBe("EM");
  expect(screen.getByText("strike").tagName).toBe("DEL");
  expect(screen.getByText("code").tagName).toBe("CODE");
  expect(screen.getByRole("link", { name: "open" }).getAttribute("href")).toBe("/charts/42");
  expect(screen.queryByRole("link", { name: "bad" })).toBeNull();
  expect(container.querySelector("img, script")).toBeNull();
});

test("existing forum topics keep their limited Markdown and existing replies remain plain", () => {
  const { rerender } = render(<DiscussionBody body={"# Title\n\n**literal**"} format="limited_markdown" />);
  expect(screen.getByRole("heading", { name: "Title" })).toBeTruthy();
  expect(screen.getByText("**literal**")).toBeTruthy();
  rerender(<DiscussionBody body={"# Existing reply"} format="plain" />);
  expect(screen.getByText("# Existing reply")).toBeTruthy();
  expect(screen.queryByRole("heading")).toBeNull();
});

import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { PageTitle } from "@/client/components/page-title";
import { EmptyState } from "@/client/components/ui-states";

test("page headings expose their explanation without replacing their accessible name", () => {
  const { rerender } = render(<PageTitle description="Review your published charts.">Your charts</PageTitle>);
  const heading = screen.getByRole("heading", { level: 1, name: "Your charts" });
  expect(heading.getAttribute("aria-describedby")).toBeTruthy();
  expect(document.getElementById(heading.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Review your published charts.");
  rerender(<PageTitle>Your charts</PageTitle>);
  expect(heading.getAttribute("aria-describedby")).toBeNull();
});

test("an empty result groups its explanation and recovery action in a named region", () => {
  render(<EmptyState title="No matching charts" description="Try a different search."><a href="/charts">Clear search</a></EmptyState>);
  const region = screen.getByRole("region", { name: "No matching charts" });
  expect(document.getElementById(region.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Try a different search.");
  expect(region.contains(screen.getByRole("link", { name: "Clear search" }))).toBe(true);
  expect(screen.getByRole("status").textContent).toBe("No matching charts");
  expect(screen.queryByRole("alert")).toBeNull();
});

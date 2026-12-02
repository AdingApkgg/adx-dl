import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { m } from "@/paraglide/messages.js";
import { AuthorNavigation } from "@/client/components/author-navigation";

test("current chart review retains its difficulty and there is no version comparison navigation", () => {
  render(<MemoryRouter initialEntries={["/me/charts/chart-a/review?difficulty=6"]}><AuthorNavigation id="chart-a" view="review" difficulty={6}/></MemoryRouter>);
  const nav = screen.getByRole("navigation", { name: m.ui_author_navigation() }), active = nav.querySelector('[aria-current="page"]');
  expect(active?.getAttribute("href")).toBe("/me/charts/chart-a/review?difficulty=6");
  expect(within(nav).getByRole("link", { name: m.chart_detail() }).getAttribute("href")).toBe("/me/charts/chart-a");
  expect(within(nav).queryByRole("link", { name: m.author_compare() })).toBeNull();
});
test("new uploads show one current workflow step and an explicit help destination", () => {
  render(<MemoryRouter initialEntries={["/me/charts/new"]}><AuthorNavigation view="new"/></MemoryRouter>);
  const nav = screen.getByRole("navigation", { name: m.ui_author_navigation() }); expect(nav.querySelectorAll('[aria-current="page"]').length).toBe(1); expect(within(nav).getByRole("link", { name: m.site_help() }).getAttribute("href")).toBe("/help/upload");
});

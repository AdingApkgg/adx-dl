import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

import { Input } from "./input";
import { Label } from "./label";
import { Textarea } from "./textarea";

test("outlined fields keep native labels, keyboard navigation and explicit sizing", async () => {
  const user = userEvent.setup();
  render(
    <>
      <Label htmlFor="name">Name</Label>
      <Input id="name" />
      <Label htmlFor="bio">Bio</Label>
      <Textarea id="bio" rows={5} aria-invalid className="min-h-32" />
      <Input aria-label="Offset" className="h-8 text-xs" disabled />
    </>
  );
  const name = screen.getByRole("textbox", { name: "Name" });
  const bio = screen.getByRole("textbox", { name: "Bio" });
  const offset = screen.getByRole("textbox", { name: "Offset" });
  await user.tab();
  expect(document.activeElement).toBe(name);
  await user.tab();
  expect(document.activeElement).toBe(bio);
  expect(bio.getAttribute("aria-invalid")).toBe("true");
  expect(bio.getAttribute("rows")).toBe("5");
  expect(bio.classList.contains("min-h-32")).toBe(true);
  expect(bio.classList.contains("min-h-24")).toBe(false);
  expect(name.classList.contains("h-14")).toBe(true);
  expect(offset.classList.contains("h-14")).toBe(false);
  expect(offset.classList.contains("text-base")).toBe(false);
  expect(offset.hasAttribute("disabled")).toBe(true);
});

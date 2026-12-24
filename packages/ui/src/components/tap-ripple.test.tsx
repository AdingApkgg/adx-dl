import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { TapRipple } from "./tap-ripple";

test("ink stays on the activated control, ignores disabled buttons and clears on teardown", () => {
  const { rerender } = render(
    <>
      <TapRipple />
      <button type="button" data-button=""><span>Apply</span></button>
      <button type="button" data-button="" disabled>Disabled</button>
    </>
  );
  const apply = screen.getByRole("button", { name: "Apply" });
  const disabled = screen.getByRole("button", { name: "Disabled" });
  fireEvent.keyDown(disabled, { key: "Enter" });
  fireEvent.keyDown(apply, { key: "Tab" });
  expect(document.querySelector("[data-md2-ink]")).toBeNull();
  fireEvent.keyDown(apply, { key: "Enter" });
  expect(document.querySelector("[data-md2-ink]")).toBe(apply);
  expect(apply.textContent).toBe("Apply");
  rerender(<><span /><button type="button" data-button=""><span>Apply</span></button></>);
  expect(apply.hasAttribute("data-md2-ink")).toBe(false);
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { Button } from "./button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "./sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

function renderSheet() {
  render(
    <Sheet>
      <SheetTrigger>S-open</SheetTrigger>
      <SheetContent closeLabel="S-close">
        <SheetTitle>S-title</SheetTitle>
        <SheetDescription>S-description</SheetDescription>
      </SheetContent>
    </Sheet>
  );
  return userEvent.setup();
}

describe("Sheet in the browser", () => {
  test("the trigger opens a named dialog whose close button uses closeLabel", async () => {
    const user = renderSheet();
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "S-open" }));
    const dialog = await screen.findByRole("dialog", { name: "S-title", description: "S-description" });
    const close = screen.getByRole("button", { name: "S-close" });
    expect(dialog.contains(close)).toBe(true);
    expect(close.getAttribute("title")).toBe("S-close");
  });

  test("Escape closes it and gives focus back to the trigger", async () => {
    const user = renderSheet();
    const trigger = screen.getByRole("button", { name: "S-open" });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog");
    // Opening moves focus into the dialog; closing must hand it back.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  test("the close button closes it", async () => {
    const user = renderSheet();
    await user.click(screen.getByRole("button", { name: "S-open" }));
    await user.click(screen.getByRole("button", { name: "S-close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("a tooltip and panel share one trigger, and closing via a link preserves its destination", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <Sheet>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger render={<SheetTrigger render={<Button>Details</Button>} />} />
            <TooltipContent>Show details</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <SheetContent closeLabel="Close" variant="centered">
          <SheetTitle>Panel</SheetTitle>
          <SheetClose nativeButton={false} role="link" render={<a href="#destination">Continue</a>} />
        </SheetContent>
      </Sheet>
    );
    const trigger = screen.getByRole("button", { name: "Details" });
    expect(container.querySelectorAll("button")).toHaveLength(1);
    await user.hover(trigger);
    // Base UI supplies a visual hint. The trigger carries the accessible name.
    const hint = await screen.findByText("Show details");
    expect(hint.getAttribute("data-slot")).toBe("tooltip-content");
    expect(hint.hasAttribute("data-open")).toBe(true);
    await user.click(trigger);
    await screen.findByRole("dialog", { name: "Panel" });
    const link = screen.getByRole("link", { name: "Continue" });
    expect(link.getAttribute("href")).toBe("#destination");
    await user.click(link);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

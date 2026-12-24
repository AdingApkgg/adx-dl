import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";

describe("DropdownMenu", () => {
  test("changing the source keeps the menu open until a format is chosen", async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" />}>Download</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup defaultValue="first">
            <DropdownMenuLabel>Source</DropdownMenuLabel>
            <DropdownMenuRadioItem value="first" closeOnClick={false}>First</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="second" closeOnClick={false}>Second</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Format</DropdownMenuLabel>
            <DropdownMenuItem onClick={onDownload}>ADX</DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );

    const trigger = screen.getByRole("button", { name: "Download" });
    await user.click(trigger);
    const source = await screen.findByRole("menuitemradio", { name: "Second" });
    await user.click(source);
    expect(source.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("group", { name: "Source" }).contains(source)).toBe(true);
    const format = screen.getByRole("menuitem", { name: "ADX" });
    expect(screen.getByRole("group", { name: "Format" }).contains(format)).toBe(true);
    await user.click(format);
    expect(onDownload).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  test("keyboard activation preserves link semantics and closes a menu in a custom portal", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const { container } = render(<div />);
    render(
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger>Navigate</DropdownMenuTrigger>
        <DropdownMenuContent container={container}>
          <DropdownMenuLinkItem href="#guide" onClick={(event) => {
            event.preventDefault();
            onNavigate();
          }}>
            Guide
          </DropdownMenuLinkItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );

    const trigger = screen.getByRole("button", { name: "Navigate" });
    await user.tab();
    expect(document.activeElement).toBe(trigger);
    await user.keyboard("{ArrowDown}");
    const link = await screen.findByRole("menuitem", { name: "Guide" });
    expect(container.contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("#guide");
    await waitFor(() => expect(document.activeElement).toBe(link));
    await user.keyboard("{Enter}");
    expect(onNavigate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

import ChartMarkdownEditor from "@/client/components/chart-markdown-editor";
import { m } from "@/paraglide/messages.js";
import { ThemeProvider } from "@astrodx/ui/theme";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, test } from "vitest";

const label = "Chart discussion";

function Editor() {
  const [body, setBody] = useState("notes");
  return <ThemeProvider><ChartMarkdownEditor label={label} body={body} onChange={setBody} disabled={false} /></ThemeProvider>;
}

test("toolbar icons are decorative and keep labels, editor focus and preview behavior", () => {
  render(<Editor />);
  for (const name of [
    m.forum_editor_bold(), m.forum_editor_italic(), m.forum_editor_strike(), m.forum_editor_link(),
    m.forum_editor_quote(), m.forum_editor_code(), m.forum_editor_code_block(), m.forum_editor_bullet(),
    m.forum_editor_numbered(), m.discussion_edit(), m.discussion_preview(),
  ]) {
    const button = screen.getByRole("button", { name });
    expect(button.getAttribute("title")).toBe(name);
    expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  }
  expect(screen.getByRole("button", { name: m.forum_editor_heading() }).textContent).toBe("Heading 2");

  const source = screen.getByRole<HTMLTextAreaElement>("textbox", { name: label });
  const bold = screen.getByRole("button", { name: m.forum_editor_bold() });
  bold.focus();
  expect(document.activeElement).toBe(bold);
  fireEvent.click(bold);
  expect(document.activeElement).toBe(source);
  fireEvent.change(source, { target: { value: "**notes**" } });

  fireEvent.click(screen.getByRole("button", { name: m.discussion_preview() }));
  const preview = screen.getByRole("region", { name: m.discussion_preview() });
  expect(within(preview).getByText("notes").tagName).toBe("STRONG");
  fireEvent.click(screen.getByRole("button", { name: m.discussion_edit() }));
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: label }).value).toBe("**notes**");
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

test("select shows the label before opening and after picking a different version", async () => {
  const user = userEvent.setup();
  const items = { "1": "First version", "2": "Second version" };
  render(
    <Select defaultValue="1" items={items}>
      <SelectTrigger aria-label="Version">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {Object.entries(items).map(([value, label]) => (
          <SelectItem key={value} value={value}>{label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const trigger = screen.getByRole("combobox", { name: "Version" });
  expect(trigger.textContent).toBe("First version");
  await user.click(trigger);
  await user.click(await screen.findByRole("option", { name: "Second version" }));
  expect(trigger.textContent).toBe("Second version");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

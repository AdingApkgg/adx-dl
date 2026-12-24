import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { RangeSlider } from "./range-slider";

function BpmSlider() {
  const [range, setRange] = useState([90, 180]);
  return (
    <RangeSlider
      reversed
      min={60}
      max={240}
      step={5}
      gradient="linear-gradient(to right, red, blue)"
      value={range}
      onValueChange={setRange}
      formatValue={(_, index) => (index === 0 ? "Min BPM" : "Max BPM")}
      renderThumbValue={String}
    />
  );
}

test("the server renders both thumb values in ascending order on the reversed track", () => {
  const html = renderToStaticMarkup(<BpmSlider />);
  expect(html).toContain('dir="rtl"');
  expect(html.match(/aria-valuenow="\d+"/g)).toEqual(['aria-valuenow="90"', 'aria-valuenow="180"']);
});

test("the reversed filter increases to the left and keeps both ends independently adjustable", async () => {
  const user = userEvent.setup();
  render(<BpmSlider />);
  const min = screen.getByRole("slider", { name: "Min BPM" });
  const max = screen.getByRole("slider", { name: "Max BPM" });

  await user.tab();
  expect(document.activeElement).toBe(min);
  await user.keyboard("{ArrowLeft}");
  expect(min.getAttribute("aria-valuenow")).toBe("95");
  await user.tab();
  expect(document.activeElement).toBe(max);
  await user.keyboard("{ArrowRight}");
  expect(max.getAttribute("aria-valuenow")).toBe("175");
  expect(min.getAttribute("aria-valuenow")).toBe("95");
});

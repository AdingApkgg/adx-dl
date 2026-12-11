import * as bunTest from "bun:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import GlobalError from "./global-error";

// The app's minimal Bun declarations don't include spyOn. This test only
// needs to replace and restore the route locale state during static rendering.
const { expect, spyOn, test } = bunTest as typeof bunTest & {
  spyOn(target: typeof React, key: "useState"): {
    mockImplementation(implementation: () => [string, () => void]): void;
    mockRestore(): void;
  };
};

const error = Object.assign(new Error("test boundary"), { digest: "test-digest" });

function markUp() {
  return renderToStaticMarkup(<GlobalError error={error} reset={() => {}} />);
}

test("the error boundary keeps a Simplified Chinese shell before hydration", () => {
  const html = markUp();
  expect(html).toContain('<html lang="zh-CN"');
  expect(html).toContain('href="/"');
  expect(html).toContain("test-digest");
});

test("the error boundary uses the HTML language and locale path after hydration", () => {
  // Static rendering cannot run effects. Supply the state the pathname effect
  // sets for a Traditional Chinese route and render the boundary itself.
  const useState = spyOn(React, "useState");
  try {
    useState.mockImplementation(() => ["zht", () => {}]);
    const html = markUp();
    expect(html).toContain('<html lang="zh-Hant"');
    expect(html).toContain('href="/zht"');
  } finally {
    useState.mockRestore();
  }
});

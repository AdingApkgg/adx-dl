import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { exportCopy } from "@/lib/chart-export/copy";
import { getDictionary, locales } from "@/lib/i18n";
import { ChartFormatDownload } from "./chart-format-download";
import { useDownloadsStore } from "./downloads/downloads-store";

const spec = { dir: "42", files: [
  { name: "maidata.txt", url: "/adxcs/42/maidata.txt" },
  { name: "track.mp3", url: "https://example.test/track.mp3" },
] };
const difficulties = [{ slot: 5, name: "Master", level: "13.3" }];

test("the localized format selector defaults to the existing Simai package", () => {
  for (const locale of locales) {
    const html = renderToStaticMarkup(
      <ChartFormatDownload id="42" locale={locale} spec={spec} difficulties={difficulties} />
    );
    expect(html).toContain(exportCopy[locale].format);
    expect(html.match(/type="radio"/g)).toHaveLength(7);
    expect(html.match(/<input(?=[^>]*type="radio")[^>]*checked[^>]*>/g)).toHaveLength(2);
    expect(html.match(/<input(?=[^>]*type="checkbox")[^>]*checked[^>]*>/g)).toHaveLength(3);
    expect(html).toMatch(/<input(?=[^>]*value="simai")(?=[^>]*checked)[^>]*>/);
    for (const label of ["MA2", "iNote JSON", "Sonolus", "MajdataPlay"]) expect(html).toContain(label);
    expect(html).not.toContain("data-majdata");
    expect(html).not.toContain("inote-majdata.mjs");
    expect(html).not.toContain("127.0.0.1");
    expect(html).not.toContain(".bin");
    expect(html).not.toContain('value="bin"');
    expect(html).toContain("data-chart-extensions");
    expect(html).not.toContain('value="txt"');
    expect(html).toMatch(/value="adx".*value="zip".*value="tar.gz"/);
    expect(html).toContain('data-chart-selection="assets"');
    expect(html).toContain('data-chart-selection="slots"');
    expect(html).toContain(getDictionary(locale).detail.onsiteDownload);
    expect(html).toContain("data-download-inline");
    expect(html.indexOf("data-download-inline")).toBeLessThan(html.indexOf("data-chart-selection"));
    expect(html).not.toContain("data-simai-text");
    expect(html).not.toContain("data-original-chart");
    expect(html).not.toContain("data-chart-export");
  }
});

test("a single file shows its actual name instead of an archive picker", () => {
  const html = renderToStaticMarkup(
    <ChartFormatDownload id="42" locale="zh" spec={{ ...spec, files: spec.files.slice(0, 1) }} difficulties={difficulties} />
  );
  expect(html).toContain('data-download-file="maidata.txt"');
  expect(html).not.toContain("data-chart-extensions");
  expect(html).toContain('data-chart-selection="slots"');
});

test("only advertise local MajdataPlay import for supported, complete archives", () => {
  const render = (files: typeof spec.files) => renderToStaticMarkup(
    <ChartFormatDownload id="42" locale="zh" spec={{ ...spec, files }} difficulties={difficulties} />
  );
  const state = useDownloadsStore.getInitialState();
  const original = state.preferredFormat;
  try {
    for (const format of ["adx", "zip", "tar.gz"] as const) {
      state.preferredFormat = format;
      const html = render(spec.files);
      expect(html).toMatch(new RegExp(`<input(?=[^>]*value="${format}")(?=[^>]*checked)[^>]*>`));
      if (format === "tar.gz") expect(html).not.toContain("MajdataPlay");
      else expect(html).toContain(`MajdataPlay 可导入 .${format}`);
      expect(render(spec.files.slice(0, 1))).not.toContain("MajdataPlay");
      expect(render(spec.files.slice(1))).not.toContain("MajdataPlay");
    }
  } finally {
    state.preferredFormat = original;
  }
});

test("preserves the legacy button alone without a source or difficulty", () => {
  for (const overrides of [{ difficulties: [] }, { spec: { dir: "42", files: [] } }]) {
    const html = renderToStaticMarkup(
      <ChartFormatDownload id="42" locale="zh" spec={spec} difficulties={difficulties} {...overrides} />
    );
    expect(html).toContain("data-download-inline");
    expect(html).not.toContain("data-chart-formats");
  }
});

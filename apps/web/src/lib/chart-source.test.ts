import { expect, test } from "bun:test";
import imports from "@/data/chart-imports.json";
import { chartSource, readChartSource } from "./chart-source";

test("keeps transcription, converter and distribution distinct", async () => {
  expect(await readChartSource("12065")).toEqual([
    { role: "game", name: "maimai", href: "https://maimai.sega.jp/" },
    { role: "transcription", name: "hapi米 · 黄金地砖", contributors: [
      { name: "hapi米", href: undefined },
      { name: "黄金地砖", href: "https://space.bilibili.com/627118098" },
    ] },
    { role: "conversion", name: "Optimai", detail: "0.2.0" },
    { role: "archive", name: "SimaiHub", href: "https://simaihub.dev/music/12065" },
    { role: "site", name: "iNote" },
  ]);
  expect((await readChartSource("525")).map((s) => s.name)).toEqual([
    "maimai", "MaiChartManager", "黄金地砖-bilibili", "SimaiHub", "iNote",
  ]);
});

test("identifies the archive independently of watermarks or tool update URLs", async () => {
  for (const id of ["12012", "12007", "10", "11965"]) {
    const steps = await readChartSource(id);
    expect(steps.map((s) => s.role)).toEqual(["game", "conversion", "archive", "site"]);
    expect(steps[1].detail).toBe("MuConvert 0.4.0-rc.7");
    expect(steps[2].name).toBe("OneCat");
  }
  expect((await readChartSource("100022")).map((s) => s.name)).toEqual([
    "maimai", "MaichartConverter", "Maicharts-in-Zip", "iNote",
  ]);
  expect((await readChartSource("1154")).map((s) => s.name)).toEqual([
    "maimai", "mai-chart-collection", "MuConvert", "iNote",
  ]);
});

test("does not guess an archive from the converter or a URL", () => {
  expect(chartSource("999999", "&ChartConvertTool=MuConvert\n&smsg=https://example.com").map((s) => s.role))
    .toEqual(["game", "conversion", "unknown", "site"]);
});

test("links only known destinations and preserves the track id", async () => {
  const legacy = await readChartSource("525");
  expect(legacy.find((step) => step.role === "publisher")?.name).toBe("黄金地砖-bilibili");
  expect(legacy.find((step) => step.role === "publisher")?.href).toBe("https://space.bilibili.com/627118098");
  const archive = legacy.find((step) => step.role === "archive");
  expect(archive?.href).toBe("https://simaihub.dev/music/525");
  expect((await readChartSource("12007"))[2].href).toBe("https://dw.moant.cn:34225/onecat/#/official");
  const steps = chartSource("9999", "&chart_publisher=Unverified\n&chart_publisher_url=https://example.org");
  expect(steps[1].href).toBeUndefined();
});

test("omits uncredited transcribers and keeps the two OneCat tool versions distinct", async () => {
  expect((await readChartSource("12042")).map((step) => step.name)).toEqual([
    "maimai", "Optimai", "SimaiHub", "iNote",
  ]);
  expect((await readChartSource("12012"))[1].name).toBe("MaiChartManager v26.3");
  expect((await readChartSource("12007"))[1].name).toBe("MaiChartManager v26.5.1.0");
  expect(chartSource("12012", "").map((step) => step.name)).toEqual(["maimai", "OneCat", "iNote"]);
  expect((await readChartSource("../12012"))[1].role).toBe("unknown");
});

test("classifies the same name by its paired source URL, not a hardcoded site name", () => {
  const credit = "&chart_publisher=SimaiHub";
  const bare = chartSource("99999", `${credit}\n&smsg=See https://example.com`);
  expect(bare[1]).toEqual({ role: "publisher", name: "SimaiHub" });
  const linked = chartSource("99999", "&chart_publisher=Archive X\n&chart_publisher_url=https://example.org/");
  expect(linked[1]).toEqual({ role: "archive", name: "Archive X" });
  const both = chartSource("99999", "&ChartPublisher=Author\n&chart_publisher=Archive X\n&chart_publisher_url=https://example.org");
  expect(both.map((s) => s.role)).toEqual(["game", "publisher", "archive", "site"]);
  for (const url of ["", "invalid", "javascript:alert(1)", "https://user@example.org/"]) {
    expect(chartSource("99999", `${credit}\n&chart_publisher_url=${url}`)[1].role).toBe("publisher");
  }
});

test("SimaiHub imports retain the track link even without TXT metadata", async () => {
  for (const id of imports.simaiHub) {
    const archive = { role: "archive", name: "SimaiHub", href: `https://simaihub.dev/music/${id}` };
    expect(chartSource(String(id), "")).toContainEqual(archive);
    const steps = await readChartSource(String(id));
    expect(steps.filter((step) => step.role === "archive")).toEqual([archive]);
  }
});

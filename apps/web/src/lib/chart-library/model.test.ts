import { describe, expect, test } from "bun:test";
import type { PersistedJob } from "@/components/site/downloads/persistence";
import { libraryChartsFromJob, mergeLibraryChart } from "./model";
import { libraryExportCharts, renderLibraryName } from "./naming";

const job: PersistedJob = {
  id: "batch", kind: "batch", title: "Batch", format: "adx", createdAt: 1,
  dirByIndex: ["000010 First", "010010 First"], groupByIndex: ["Group A", "Group B"],
  files: [
    { name: "0/maidata.txt", url: "/adxcs/10/maidata.txt", bytes: 20 },
    { name: "0/track.mp3", url: "https://astrodx-charts.saop.cc/0/10/track.mp3" },
    { name: "1/maidata.txt", url: "/adxcs/10010/maidata.txt", bytes: 25 },
    { name: "1/pv.mp4", url: "https://astrodx-charts.saop.cc/1/10010/pv.mp4", bytes: 100 },
  ],
};

describe("chart library", () => {
  test("recovers separate chart variants from a completed batch", () => {
    const charts = libraryChartsFromJob(job, 100);
    expect(charts.map(({ id, title, group }) => [id, title, group])).toEqual([
      ["/adxcs/10/maidata.txt", "First", "Group A"],
      ["/adxcs/10010/maidata.txt", "First", "Group B"],
    ]);
    expect(charts[1].original.files.map((file) => file.name)).toEqual(["maidata.txt", "pv.mp4"]);
  });

  test("a later download keeps personal naming, grouping, and downloaded optional files", () => {
    const original = libraryChartsFromJob(job, 100)[1];
    const edited = { ...original, name: "My chart", group: "" };
    const next = libraryChartsFromJob({ ...job, files: job.files.filter((file) => !file.name.endsWith("pv.mp4")) }, 200)[1];
    const merged = mergeLibraryChart(edited, next);
    expect(merged).toMatchObject({ name: "My chart", group: "", downloadedAt: 200 });
    expect(merged.original.files.map((file) => file.name)).toEqual(["maidata.txt", "pv.mp4"]);
  });

  test("renders templates and exports sanitized and distinct chart directories", () => {
    const [first, second] = libraryChartsFromJob(job, 100);
    expect(renderLibraryName("{index} {title} [{group}]", first, 2, "Ungrouped")).toBe("03 First [Group A]");
    const [a, b] = libraryExportCharts([
      { ...first, name: "../A?", group: "a/b" },
      { ...second, name: "../A?", group: "a:b" },
    ]);
    expect(a.dir).toBe("000010 _A_");
    expect(b.dir).toBe("010010 _A_");
    expect([a.groupDir, b.groupDir]).toEqual(["a_b", "a_b (2)"]);
  });
});

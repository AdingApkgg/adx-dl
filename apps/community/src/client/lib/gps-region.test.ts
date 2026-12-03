import { expect, spyOn, test } from "bun:test";
import { type CountryBoundaries, countryCodeAt, lookupGpsRegion, lookupGpsRegionCode } from "./gps-region";

const asset = new URL("../../../public/geo/country-regions-ne-5.1.2.json", import.meta.url);
const data = await Bun.file(asset).json() as CountryBoundaries;

test("versioned geometry resolves countries, overseas regions and the antimeridian", () => {
  const cases: [latitude: number, longitude: number, expected: string | null][] = [
    [34.052, -118.244, "US"],
    [1.3521, 103.8198, "SG"],
    [35.68, 139.76, "JP"],
    [22.28, 114.15, "HK"],
    [25.033, 121.565, "TW"],
    [60.1, 19.94, "AX"],
    [-16.8, 180, "FJ"],
    [-16.8, -180, "FJ"],
    [0, -140, null],
    [91, 8, null],
    [30, Number.NaN, null],
  ];
  expect(new Set(data.polygons.map(([code]) => code)).size).toBe(247);
  for (const [latitude, longitude, expected] of cases) {
    expect(countryCodeAt(data, latitude, longitude)).toBe(expected);
  }
});

test("the lookup excludes polygon holes and declines overlapping region matches", () => {
  const outer = [0, 0, 10, 0, 0, 10, -10, 0];
  const hole = [4, 4, 2, 0, 0, 2, -2, 0];
  const example: CountryBoundaries = {
    format: 1, scale: 1,
    polygons: [["US", 0, 0, 10, 10, [outer, hole]]],
  };
  expect(countryCodeAt(example, 1, 1)).toBe("US");
  expect(countryCodeAt(example, 5, 5)).toBeNull();
  expect(countryCodeAt({
    ...example,
    polygons: [...example.polygons, ["CA", 0, 0, 10, 10, [outer]]],
  }, 1, 1)).toBeNull();
});

test("the browser sends only a static same-origin lookup, then localizes results on device", async () => {
  const fetchSpy = spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("temporary connection failure"));
  fetchSpy.mockResolvedValueOnce(new Response(Bun.file(asset)));
  try {
    const aborted = AbortSignal.abort();
    await expect(lookupGpsRegion(35.68, 139.76, "en", aborted)).rejects.toBe(aborted.reason);
    expect(await lookupGpsRegion(Number.NaN, 139.76, "en")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    const signal = new AbortController().signal;
    await expect(lookupGpsRegion(1.3521, 103.8198, "zh", signal)).rejects.toThrow("temporary connection failure");
    expect(await lookupGpsRegion(1.3521, 103.8198, "zh", signal)).toBe("新加坡");
    expect(await lookupGpsRegion(35.68, 139.76, "ja")).toBe("日本");
    expect(await lookupGpsRegionCode(35.68, 139.76)).toBe("JP");
    expect(await lookupGpsRegion(0, -140, "en")).toBeNull();
    expect(fetchSpy.mock.calls).toEqual([
      ["/geo/country-regions-ne-5.1.2.json", { credentials: "omit", signal }],
      ["/geo/country-regions-ne-5.1.2.json", { credentials: "omit", signal }],
    ]);
  } finally {
    fetchSpy.mockRestore();
  }
});

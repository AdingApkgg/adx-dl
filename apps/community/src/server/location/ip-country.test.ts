import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { locationFromXdbRegion, createIpCountryLookup } from "./ip-country";

test("uses country, region, and city without exposing the ISP", () => {
  expect(locationFromXdbRegion("Japan|Tokyo|Shinjuku|Example|JP")).toEqual({ countryCode: "JP", region: "Tokyo", city: "Shinjuku" });
  expect(locationFromXdbRegion("Kosovo|0|0|0|XK")).toEqual({ countryCode: "XK", region: null, city: null });
  for (const value of ["", "Japan|Tokyo|0|0", "Reserved|Reserved|Reserved|0|0", "Unknown|0|0|0|ZZ"]) {
    expect(locationFromXdbRegion(value)).toBeNull();
  }
});

test("malformed addresses and missing local databases return an unknown location", async () => {
  const empty = await mkdtemp(join(tmpdir(), "adxc-empty-xdb-"));
  try {
    const lookup = createIpCountryLookup(empty);
    expect(await lookup("not-an-address")).toBeNull();
    expect(await lookup("8.8.8.8")).toBeNull();
    expect(await lookup("8.8.8.8")).toBeNull();
    expect(await lookup("2001:4860:4860::8888")).toBeNull();
  } finally {
    await rm(empty, { recursive: true });
  }
});

const dataDirectory = process.env.IP_LOCATION_TEST_DATA_DIR;
test.skipIf(!dataDirectory)("official IPv4 and IPv6 databases resolve public IPs and ignore reserved ranges", async () => {
  const lookup = createIpCountryLookup(dataDirectory);
  expect(await lookup("8.8.8.8")).toEqual({ countryCode: "US", region: "California", city: null });
  expect((await lookup("::ffff:8.8.8.8"))?.countryCode).toBe("US");
  expect((await lookup("::ffff:0808:0808"))?.countryCode).toBe("US");
  expect((await lookup("2001:4860:4860::8888"))?.countryCode).toBe("US");
  expect(await lookup("127.0.0.1")).toBeNull();
  expect(await lookup("::1")).toBeNull();
});

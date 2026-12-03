import { expect, test } from "bun:test";
import { parseDeviceNames } from "./device-names";

test("device names exclude version and hardware details", () => {
  const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.1.2 Safari/537.36";
  expect(parseDeviceNames(userAgent, { knownBrowserOnly: true })).toEqual({ browser: "Chrome", os: "Windows" });
});

test("the current device drops unrecognized browser names without losing a recognized OS", () => {
  const userAgent = "DeviceSentinel/123 (Windows NT 10.0)";
  expect(parseDeviceNames(userAgent)).toEqual({ browser: "DeviceSentinel", os: "Windows" });
  expect(parseDeviceNames(userAgent, { knownBrowserOnly: true })).toEqual({ browser: null, os: "Windows" });
});

test("missing user agents and browser tokens beyond the parse limit are unknown", () => {
  expect(parseDeviceNames(null)).toEqual({ browser: null, os: null });
  expect(parseDeviceNames(`${"X".repeat(1_024)} Chrome/143.0.1.2 Safari/537.36`, { knownBrowserOnly: true }))
    .toEqual({ browser: null, os: null });
});

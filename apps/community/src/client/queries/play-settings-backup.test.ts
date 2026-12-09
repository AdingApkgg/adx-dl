import { expect, test } from "bun:test";
import { createApiClient } from "@/shared/api-client";
import { playSettingsBackupApi } from "./play-settings-backup";

const settings = { speed: 5, volume: 80, hitVolume: 50, guideVolume: 0, brightness: 18, line: "simple", feedback: true } as const;
const payload = { backup: { settings, updatedAt: "2026-12-09T00:00:00.000Z" } };

test("backup requests are manual, session-bound, no-store and upload only portable settings", async () => {
  const requests: Request[] = [];
  const api = playSettingsBackupApi(createApiClient("https://community.test", { fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return Response.json(payload);
  } }));
  expect(requests).toHaveLength(0);
  expect(await api.load("player")).toEqual(payload);
  const local = { ...settings, offsetMs: 126, judgeA: 1, judgeB: -1, panelButtons: false, permissions: ["serial"] };
  expect(await api.save("player", local)).toEqual(payload);
  expect(requests.map(r => r.method)).toEqual(["GET", "PUT"]);
  for (const request of requests) {
    expect(request.url).toBe("https://community.test/api/v1/me/play-settings-backup");
    expect(request.headers.get("X-AstroDX-Actor")).toBe("player");
    expect(request.cache).toBe("no-store");
  }
  expect(requests[0].body).toBeNull();
  expect(requests[1].headers.get("content-type")).toBe("application/json");
  expect(await requests[1].json()).toEqual(settings);
});

test("rejects unexpected or malformed response settings instead of applying them", async () => {
  const api = playSettingsBackupApi(createApiClient("https://community.test", { fetch: async () =>
    Response.json({ backup: { ...payload.backup, settings: { ...settings, judgeB: -1 } } }) }));
  await expect(api.load("player")).rejects.toThrow();
});

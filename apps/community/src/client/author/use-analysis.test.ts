import { expect, spyOn, test } from "bun:test";
import { publicB2FileUrl } from "@/shared/downloads";
import { readBoundedSource } from "./use-analysis";

const sourcePath = "/api/v1/me/charts/chart/versions/version/assets/maidata";
const digest = "a".repeat(64);
const source = "&title=Example\n&inote_6=(120){4}1,2,3,E\n";

function stubSource(redirectedUrl?: string) {
  const fakeFetch = async (_url: Parameters<typeof fetch>[0], options?: Parameters<typeof fetch>[1]) => {
    if (redirectedUrl && options?.redirect === "error") throw new TypeError("Unexpected redirect");
    const response = new Response(source);
    if (redirectedUrl) Object.defineProperties(response, {
      redirected: { value: true },
      url: { value: redirectedUrl },
    });
    return response;
  };
  return spyOn(globalThis, "fetch").mockImplementation(Object.assign(fakeFetch, { preconnect: fetch.preconnect }));
}

test("reads the exact Cloudflare CAS source and retains same-origin credentials", async () => {
  const fetch = stubSource(publicB2FileUrl(digest, "txt"));
  try {
    const signal = AbortSignal.timeout(1000);
    expect(await readBoundedSource(sourcePath, signal, digest)).toEqual(source);
    expect(fetch).toHaveBeenCalledWith(sourcePath, expect.objectContaining({ signal, credentials: "same-origin" }));
  } finally {
    fetch.mockRestore();
  }
});

test("rejects a CAS redirect to a different object", async () => {
  const fetch = stubSource(publicB2FileUrl("b".repeat(64), "txt"));
  try {
    await expect(readBoundedSource(sourcePath, AbortSignal.timeout(1000), digest)).rejects.toThrow("SOURCE_REDIRECT");
  } finally {
    fetch.mockRestore();
  }
});

test("still reads same-origin legacy source bytes", async () => {
  const fetch = stubSource();
  try {
    expect(await readBoundedSource(sourcePath, AbortSignal.timeout(1000))).toEqual(source);
  } finally {
    fetch.mockRestore();
  }
});

// The old chart URL remains the SWR and download history key. A catalog
// chart is always reconstructed from P0. A legacy partial TXT must restart
// with a full 200 response, since its byte offsets and validator are stale.
export async function fetchChartAsset(url: string, options?: RequestInit): Promise<Response> {
  const match = /^\/adxcs\/(\d+)\/maidata\.txt$/.exec(url);
  if (!match || typeof window === "undefined") return fetch(url, options);
  const { readChart } = await import("./reader");
  const document = await readChart(match[1], options?.signal);
  const bytes = new TextEncoder().encode(await document.simai());
  options?.signal?.throwIfAborted();
  return new Response(bytes, { headers: {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": String(bytes.byteLength),
  } });
}

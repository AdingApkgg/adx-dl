import { z } from "zod";
import { ApiError } from "@/shared/api-client";

const paused = z.strictObject({ mode: z.literal("waiting"), reason: z.literal("STORAGE_MAINTENANCE") });
export type PublicationWait = { mode: "waiting"; seconds: number };

export async function readPublicationWait(response: Pick<Response, "headers" | "json" | "status">): Promise<PublicationWait> {
  if (response.status !== 202 || !paused.safeParse(await response.json()).success)
    throw new ApiError(502, "CHART_PUBLISH_RESPONSE_INVALID", "Unexpected publication response");
  const seconds = Number(response.headers.get("retry-after"));
  return { mode: "waiting", seconds: Number.isInteger(seconds) && seconds >= 2 && seconds <= 10 ? seconds : 3 };
}

// Maintenance leases last at most five minutes. Leave time for the role to resume,
// but don't send an old confirmation if a phone wakes up much later.
export function publicationWaiter(signal: AbortSignal) {
  let deadline: number | undefined;
  function checkDeadline(at: number) {
    if (deadline !== undefined && at >= deadline)
      throw new ApiError(503, "CHART_BACKUP_WAIT_EXPIRED", "Backup wait expired");
  }
  return async (seconds: number) => {
    signal.throwIfAborted();
    deadline ??= Date.now() + 330_000;
    const delay = seconds * 1000 + Math.floor(Math.random() * 500);
    checkDeadline(Date.now() + delay);
    await new Promise<void>((resolve, reject) => {
      const cancel = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", cancel);
        resolve();
      }, delay);
      signal.addEventListener("abort", cancel, { once: true });
    });
    signal.throwIfAborted();
    checkDeadline(Date.now());
  };
}

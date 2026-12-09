import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Button } from "@/client/components/ui/button";
import { getRenderApi } from "@/client/lib/browser";
import { meQuery } from "@/client/queries/me";
import { m } from "@/paraglide/messages.js";

/** Do not interpret an unavailable identity service as a confirmed guest session. */
export function PlayViewer({ children }: { children: (actorId: string | null) => ReactNode }) {
  const viewer = useQuery({ ...meQuery(getRenderApi()), refetchOnWindowFocus: "always" });
  if (viewer.isPending) return <p role="status">{m.play_checking_account()}</p>;
  if (viewer.isError && viewer.data === undefined) return <div className="flex flex-wrap items-center gap-3">
    <p role="alert">{m.play_check_account_error()}</p>
    <Button type="button" variant="outline" onClick={() => void viewer.refetch()}>{m.author_retry()}</Button>
  </div>;
  if (viewer.data && viewer.data.status !== "active") return <p role="alert">{m.play_account_unavailable()}</p>;
  return children(viewer.data?.id ?? null);
}

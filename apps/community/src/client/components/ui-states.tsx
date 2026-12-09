import { Text } from "@cloudflare/kumo";
import { useId, type ReactNode } from "react";
import { InboxIcon } from "@/client/components/ui/icons";
import { Skeleton } from "@/client/components/ui/skeleton";

/** Static empty content is distinct from loading and service errors. */
export function EmptyState({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  const titleId = useId(), descriptionId = useId();
  return <section aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} className="community-empty community-empty-state">
    <span aria-hidden="true" className="community-state-icon"><InboxIcon /></span>
    <div className="community-state-copy">
      <Text as="p" id={titleId} role="status" bold>{title}</Text>
      {description ? <Text as="p" id={descriptionId} variant="secondary">{description}</Text> : null}
    </div>
    {children ? <div className="community-toolbar justify-center">{children}</div> : null}
  </section>;
}
export function LoadingState({ label, framed = true }: { label: string; framed?: boolean }) {
  return <div className={framed ? "community-panel space-y-4" : "space-y-2"}>
    <Text as="p" role="status" variant="secondary">{label}</Text>
    <div aria-hidden="true" className="space-y-3">
      <Skeleton className="h-5 w-2/3 max-w-64" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-4/5" />
    </div>
  </div>;
}

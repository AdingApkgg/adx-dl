import { SkeletonLine } from "@cloudflare/kumo/components/loader";
import type { ComponentProps } from "react";

function Skeleton({ children, ...props }: ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden="true" {...props}>
    <SkeletonLine minWidth={100} maxWidth={100} minDuration={1.5} maxDuration={1.5}
      minDelay={0} maxDelay={0} />
    {children}
  </div>;
}

export { Skeleton };

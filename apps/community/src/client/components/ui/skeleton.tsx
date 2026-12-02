import { Skeleton as FluentSkeleton, SkeletonItem } from "@fluentui/react-components";
import type { ComponentProps } from "react";

function Skeleton({ children, ...props }: ComponentProps<"div">) {
  return (
    <FluentSkeleton data-slot="skeleton" aria-hidden="true" {...props}>
      <SkeletonItem />
      {children}
    </FluentSkeleton>
  );
}

export { Skeleton };

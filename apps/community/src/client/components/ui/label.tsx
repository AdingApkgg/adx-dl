import { Label as KumoLabel } from "@cloudflare/kumo/components/label";
import type { ComponentProps } from "react";

function Label({ children, htmlFor, ...props }: ComponentProps<"label">) {
  // Kumo Label doesn't forward arbitrary native attributes or refs. asContent
  // gives us its content styling without nesting a second label element.
  return <label data-slot="label" htmlFor={htmlFor} {...props}><KumoLabel asContent>{children}</KumoLabel></label>;
}

export { Label };

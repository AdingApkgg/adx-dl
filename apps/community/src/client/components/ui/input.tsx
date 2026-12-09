import { Input as KumoInput } from "@cloudflare/kumo/components/input";
import type { ComponentProps } from "react";

function Input({ type = "text", size, children: _children, ...props }: ComponentProps<"input">) {
  // Kumo's size is a visual variant; the public wrapper's numeric size is the
  // native character width. Its render element preserves that native attribute.
  return <KumoInput data-slot="input" type={type} {...props} render={<input size={size} />} />;
}

export { Input };

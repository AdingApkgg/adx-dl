import { Label as FluentLabel } from "@fluentui/react-components";
import type { ComponentProps } from "react";

function Label(props: ComponentProps<"label">) {
  return <FluentLabel data-slot="label" {...props} />;
}

export { Label };

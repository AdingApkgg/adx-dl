import { InputArea } from "@cloudflare/kumo/components/input";
import type { ComponentProps } from "react";

function Textarea({ rows = 3, ...props }: ComponentProps<"textarea">) {
  return <InputArea data-slot="textarea" rows={rows} {...props} />;
}

export { Textarea };

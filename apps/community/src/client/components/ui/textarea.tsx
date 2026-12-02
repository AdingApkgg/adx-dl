import { type SlotRenderFunction, Textarea as FluentTextarea } from "@fluentui/react-components";
import type { ComponentProps, ReactNode } from "react";

function Textarea({
  className,
  style,
  value,
  defaultValue,
  onChange,
  rows,
  ...props
}: ComponentProps<"textarea">) {
  const root = { "data-slot": "textarea", className, style };
  const nativeTextarea: SlotRenderFunction<ComponentProps<"textarea">> = (_, textareaProps) => (
    <textarea {...textareaProps} value={undefined} defaultValue={defaultValue} onChange={onChange} />
  );
  return (
    <FluentTextarea
      {...props}
      root={root}
      textarea={value === undefined ? { children: nativeTextarea as unknown as ReactNode } : undefined}
      rows={rows ?? 3}
      resize="vertical"
      value={value === undefined ? undefined : String(value)}
      onChange={onChange}
    />
  );
}

export { Textarea };

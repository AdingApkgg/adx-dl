import { inputVariants } from "@cloudflare/kumo/components/input";
import { Field } from "@cloudflare/kumo/primitives/field";
import { Input as KumoInput } from "@cloudflare/kumo/primitives/input";
import type { ComponentPropsWithRef } from "react";

type SelectProps = Omit<ComponentPropsWithRef<"select">, "size">;

export function Select({ className, disabled, ...props }: SelectProps) {
  // The high-level Select consumes custom Option components rather than native
  // options. Field.Control's render API retains native GET forms, events, refs,
  // reset, browser keyboard navigation and required validation.
  return <Field.Control disabled={disabled} render={
    <select data-slot="select" {...props} disabled={disabled}
      className={[inputVariants(), "community-select", className].filter(Boolean).join(" ")} />
  } />;
}

type CheckboxProps = Omit<ComponentPropsWithRef<"input">, "children" | "size" | "type">;

export function Checkbox({ className, ...props }: CheckboxProps) {
  // Kumo Checkbox exposes a button ref / checked callback, not the native input
  // event/ref/value API used by these forms. Its Input primitive lets the browser
  // own checkbox semantics while using Kumo's focus, disabled and color tokens.
  return <KumoInput data-slot="checkbox" {...props} type="checkbox"
    className={["community-checkbox", className].filter(Boolean).join(" ")} />;
}

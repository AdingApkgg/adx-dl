import { Checkbox as FluentCheckbox, Select as FluentSelect } from "@fluentui/react-components";
import type { ComponentPropsWithRef } from "react";

type SelectProps = Omit<ComponentPropsWithRef<"select">, "size">;

export function Select({ className, ...props }: SelectProps) {
  return <FluentSelect data-slot="select" className={className} {...props} />;
}

type CheckboxProps = Omit<ComponentPropsWithRef<"input">, "children" | "size" | "type">;

export function Checkbox(props: CheckboxProps) {
  return <FluentCheckbox className="community-checkbox" {...props} />;
}

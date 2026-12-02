import {
  Input as FluentInput,
  type InputProps as FluentInputProps,
  type SlotRenderFunction,
} from "@fluentui/react-components";
import type { ComponentProps } from "react";

const fluentTypes: ReadonlySet<string> = new Set<FluentInputProps["type"] & string>([
  "text", "email", "password", "search", "tel", "url", "date", "datetime-local",
  "month", "number", "time", "week",
]);

function isFluentInputType(type: string): type is NonNullable<FluentInputProps["type"]> {
  return fluentTypes.has(type);
}

function Input({
  type = "text",
  className,
  style,
  size,
  value,
  defaultValue,
  onChange,
  children: _children,
  ...props
}: ComponentProps<"input">) {
  if (!isFluentInputType(type)) {
    return (
      <input
        data-slot="input"
        type={type}
        className={className}
        style={style}
        size={size}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        {...props}
      />
    );
  }

  const root = { "data-slot": "input", className, style };
  // Fluent tracks defaultValue in React state. Keep the native slot
  // uncontrolled so the password settings form can clear it with form.reset().
  const nativeInput: SlotRenderFunction<ComponentProps<"input">> = (_, inputProps) => (
    <input {...inputProps} value={undefined} defaultValue={defaultValue} onChange={onChange} />
  );
  // Fluent's slot runtime accepts render callbacks for void elements as well.
  // Its input prop type excludes children because the native input is void.
  const input = value === undefined
    ? ({ size, children: nativeInput } as unknown as NonNullable<FluentInputProps["input"]>)
    : { size };
  return (
    <FluentInput
      {...props}
      root={root}
      input={input}
      type={type}
      value={value === undefined ? undefined : String(value)}
      onChange={onChange}
    />
  );
}

export { Input };

import type * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "../lib/utils"

// The inner ring adds the second pixel on focus without changing text layout.
const textFieldClassName =
  "w-full min-w-0 rounded-lg border border-input bg-transparent px-4 text-base leading-6 tracking-[0.03125em] text-foreground caret-primary transition-[border-color,box-shadow] outline-hidden placeholder:text-muted-foreground hover:not-focus:not-aria-invalid:enabled:border-foreground focus:border-primary focus:inset-ring-1 focus:inset-ring-primary aria-invalid:border-destructive aria-invalid:caret-destructive aria-invalid:focus:border-destructive aria-invalid:focus:inset-ring-destructive disabled:cursor-not-allowed disabled:border-foreground/12 disabled:text-foreground/38 disabled:placeholder:text-foreground/38"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        textFieldClassName,
        "h-14 file:mr-2 file:h-full file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-primary",
        className
      )}
      {...props}
    />
  )
}

export { Input, textFieldClassName }

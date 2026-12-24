import type * as React from "react"
import { cn } from "../lib/utils"
import { textFieldClassName } from "./input"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        textFieldClassName,
        "block min-h-24 resize-y py-4",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }

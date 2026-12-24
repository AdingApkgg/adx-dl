import type * as React from "react"

import { cn } from "../lib/utils"

function Label({
  className,
  htmlFor,
  children,
  ...props
}: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      htmlFor={htmlFor}
      className={cn(
        "flex items-center gap-2 text-sm leading-5 font-medium tracking-[0.007em] text-foreground/87 select-none group-data-disabled:pointer-events-none group-data-disabled:text-foreground/38 peer-disabled:cursor-not-allowed peer-disabled:text-foreground/38 has-[+_:focus]:text-primary has-[+_[aria-invalid=true]]:text-destructive",
        className
      )}
      {...props}
    >
      {children}
    </label>
  )
}

export { Label }

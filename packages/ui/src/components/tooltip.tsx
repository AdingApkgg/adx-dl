"use client"

import type * as React from "react"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"

import { cn, type StyledProps } from "../lib/utils"

function TooltipProvider({
  delay = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider delay={delay} {...props} />
}

function Tooltip(props: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root {...props} />
}

function TooltipTrigger(props: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 8,
  align = "center",
  alignOffset = 0,
  children,
  container,
  ...props
}: StyledProps<typeof TooltipPrimitive.Popup> &
  Pick<TooltipPrimitive.Positioner.Props, "side" | "sideOffset" | "align" | "alignOffset"> & {
  /** Portal target override — required inside a Fullscreen API element, where
   *  the default body portal would render outside the fullscreened subtree. */
  container?: HTMLElement | null
}) {
  return (
    <TooltipPrimitive.Portal container={container ?? undefined} className={container ? "contents" : undefined}>
      <TooltipPrimitive.Positioner
        className="isolate z-50"
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          data-motion-surface="popup"
          className={cn(
            "z-50 inline-flex min-h-6 w-fit max-w-[min(20rem,calc(100vw-1rem))] origin-(--transform-origin) items-center gap-2 rounded-md bg-[#616161]/95 px-2 py-1 text-xs leading-4 text-white shadow-md2-4 pointer-coarse:min-h-8 pointer-coarse:px-4 pointer-coarse:text-sm",
            className
          )}
          {...props}
        >
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }

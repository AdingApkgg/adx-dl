"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"

import { motion, motionPresets, getMotionTransition, useReducedMotion } from "../motion"
import { cn, type StyledProps } from "../lib/utils"

// Per-list layoutId scope + variant, so multiple lists never share an indicator.
const TabsIndicatorContext = React.createContext<{
  layoutId: string
  variant: "default" | "line"
} | null>(null)

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: StyledProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      orientation={orientation}
      className={cn("group/tabs flex min-w-0 max-w-full gap-2 data-horizontal:flex-col", className)}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "group/tabs-list inline-flex min-h-12 max-w-full items-stretch justify-start text-muted-foreground group-data-horizontal/tabs:overflow-x-auto group-data-horizontal/tabs:overflow-y-hidden group-data-horizontal/tabs:overscroll-x-contain group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col",
  {
    variants: {
      variant: {
        default: "bg-card group-data-horizontal/tabs:w-full",
        line: "w-fit bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  ...props
}: StyledProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  const layoutId = React.useId()
  const indicator = React.useMemo(
    () => ({ layoutId, variant: variant ?? "default" }),
    [layoutId, variant]
  )
  return (
    <TabsIndicatorContext.Provider value={indicator}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={variant}
        activateOnFocus
        className={cn(tabsListVariants({ variant }), className)}
        {...props}
      />
    </TabsIndicatorContext.Provider>
  )
}

const tabBaseClassName =
  "relative inline-flex min-h-12 min-w-18 flex-[1_0_auto] items-center justify-center gap-2 px-4 text-sm font-medium tracking-wide whitespace-nowrap transition-colors group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:bg-primary/4 focus-visible:bg-primary/12 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary active:bg-primary/12 data-active:text-primary disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-6"

// Tab-styled controls without panels (e.g. catalog filters) keep a CSS
// underline. Actual tabs move a single shared indicator between triggers.
const tabsTriggerClassName = cn(
  tabBaseClassName,
  "after:absolute after:bg-primary after:opacity-0 after:transition-opacity data-active:after:opacity-100 group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:right-0 group-data-vertical/tabs:after:w-0.5"
)

function TabsTrigger({
  className,
  children,
  value,
  ...props
}: Omit<StyledProps<typeof TabsPrimitive.Tab>, "render" | "nativeButton">) {
  const indicator = React.useContext(TabsIndicatorContext)
  const reduced = useReducedMotion()
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      value={value}
      className={cn(indicator ? tabBaseClassName : tabsTriggerClassName, className)}
      {...props}
      render={(buttonProps, { active }) => (
        <button type="button" {...buttonProps}>
          {active && indicator ? (
            <motion.span
              data-slot="tabs-indicator"
              data-variant={indicator.variant}
              aria-hidden="true"
              layoutId={reduced ? undefined : indicator.layoutId}
              initial={false}
              transition={getMotionTransition(motionPresets.selection.move.scheme, motionPresets.selection.move.tempo, reduced)}
              className="pointer-events-none absolute bg-primary group-data-horizontal/tabs:inset-x-0 group-data-horizontal/tabs:bottom-0 group-data-horizontal/tabs:h-0.5 group-data-vertical/tabs:inset-y-0 group-data-vertical/tabs:right-0 group-data-vertical/tabs:w-0.5"
            />
          ) : null}
          {children}
        </button>
      )}
    />
  )
}

function TabsContent({
  className,
  ...props
}: StyledProps<typeof TabsPrimitive.Panel>) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("min-w-0 flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants, tabsTriggerClassName }

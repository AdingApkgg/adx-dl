"use client"

import type * as React from "react"
import { Menu as DropdownMenuPrimitive } from "@base-ui/react/menu"
import { CheckIcon } from "lucide-react"

import { cn, type StyledProps } from "../lib/utils"

const DropdownMenu = DropdownMenuPrimitive.Root

function DropdownMenuTrigger(props: React.ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return <DropdownMenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
}

function DropdownMenuContent({
  className,
  side,
  sideOffset = 4,
  align = "end",
  alignOffset,
  collisionPadding,
  container,
  instant = false,
  ...props
}: StyledProps<typeof DropdownMenuPrimitive.Popup> &
  Pick<DropdownMenuPrimitive.Positioner.Props, "side" | "sideOffset" | "align" | "alignOffset" | "collisionPadding"> & {
    /** Fullscreen API menus must portal into the fullscreened subtree. */
    container?: DropdownMenuPrimitive.Portal.Props["container"]
    instant?: boolean
  }) {
  return (
    // The preview container is a grid. Its portal must not add a grid row.
    <DropdownMenuPrimitive.Portal container={container ?? undefined} className={container ? "contents" : undefined}>
      <DropdownMenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        collisionPadding={collisionPadding}
      >
        <DropdownMenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          data-motion-surface="popup"
          data-motion-instant={instant || undefined}
          className={cn(
            "relative max-h-(--available-height) max-w-[calc(100vw-1rem)] min-w-28 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-md bg-popover py-2 text-popover-foreground shadow-md2-8 outline-none data-closed:overflow-hidden",
            className
          )}
          {...props}
        />
      </DropdownMenuPrimitive.Positioner>
    </DropdownMenuPrimitive.Portal>
  )
}

function DropdownMenuGroup(props: React.ComponentProps<typeof DropdownMenuPrimitive.Group>) {
  return <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
}

const itemClassName =
  "relative flex min-h-12 w-full cursor-default items-center gap-4 px-4 py-2 text-base leading-6 outline-hidden transition-colors select-none data-highlighted:bg-foreground/8 data-checked:bg-primary/8 data-checked:font-medium data-checked:data-highlighted:bg-primary/15 data-disabled:pointer-events-none data-disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-6"

function DropdownMenuItem({
  className,
  ...props
}: StyledProps<typeof DropdownMenuPrimitive.Item>) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(itemClassName, className)}
      {...props}
    />
  )
}

function DropdownMenuLinkItem({
  className,
  ...props
}: StyledProps<typeof DropdownMenuPrimitive.LinkItem>) {
  return (
    <DropdownMenuPrimitive.LinkItem
      data-slot="dropdown-menu-item"
      closeOnClick
      className={cn(itemClassName, "aria-[current=page]:font-medium aria-[current=true]:font-medium", className)}
      {...props}
    />
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: StyledProps<typeof DropdownMenuPrimitive.CheckboxItem>) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={cn(itemClassName, "pr-12", className)}
      {...props}
    >
      {children}
      <DropdownMenuPrimitive.CheckboxItemIndicator
        data-slot="dropdown-menu-checkbox-item-indicator"
        className="pointer-events-none absolute right-4 flex size-5 items-center justify-center text-primary"
      >
        <CheckIcon className="size-5" />
      </DropdownMenuPrimitive.CheckboxItemIndicator>
    </DropdownMenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup(props: React.ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  return <DropdownMenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: StyledProps<typeof DropdownMenuPrimitive.RadioItem>) {
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(itemClassName, "pr-12", className)}
      {...props}
    >
      {children}
      <DropdownMenuPrimitive.RadioItemIndicator
        data-slot="dropdown-menu-radio-item-indicator"
        className="pointer-events-none absolute right-4 flex size-5 items-center justify-center text-primary"
      >
        <CheckIcon className="size-5" />
      </DropdownMenuPrimitive.RadioItemIndicator>
    </DropdownMenuPrimitive.RadioItem>
  )
}

function DropdownMenuLabel({
  className,
  ...props
}: StyledProps<typeof DropdownMenuPrimitive.GroupLabel>) {
  return (
    <DropdownMenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      className={cn("px-4 py-2 text-sm font-medium text-muted-foreground", className)}
      {...props}
    />
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: StyledProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn("my-2 h-px bg-border", className)}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
}

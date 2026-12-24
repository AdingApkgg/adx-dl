"use client";

import type * as React from "react";
import { XIcon } from "lucide-react";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";

import { cn, type StyledProps } from "../lib/utils";
import { Button } from "./button";

function Sheet(
  props: React.ComponentProps<typeof SheetPrimitive.Root>
) {
  return <SheetPrimitive.Root {...props} />;
}

function SheetTrigger(
  props: React.ComponentProps<typeof SheetPrimitive.Trigger>
) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose(
  props: React.ComponentProps<typeof SheetPrimitive.Close>
) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

/** All three layouts use the same dialog focus trap and dismissal behavior. */
type SheetVariant = "side" | "centered" | "fullscreen";

const sheetVariantClass: Record<SheetVariant, string> = {
  side: cn(
    "inset-y-0 right-0 h-dvh w-full max-w-2xl rounded-none shadow-md2-16"
  ),
  // `inset-0 + m-auto` centers without a transform. A translate-based centering
  // would conflict with the surface transition, which owns transform during
  // entrance and interruption. Centering stays independent of animation.
  //
  // `h-fit` means the panel is only as tall as its content, so whatever this
  // wraps must contribute an intrinsic height — a `flex: 1 1 0%` child does not,
  // and WebKit collapses it (see the note in chart-detail-actions.tsx). The cap
  // is in `dvh` so a mobile browser's retractable chrome shrinks the panel
  // instead of pushing its bottom off-screen.
  centered: cn(
    "inset-0 m-auto h-fit max-h-[min(88dvh,760px)] w-[calc(100vw-2rem)] max-w-4xl rounded-md shadow-md2-24"
  ),
  fullscreen: cn(
    "inset-0 h-dvh w-full rounded-none"
  ),
};

function SheetContent({
  className,
  children,
  closeLabel,
  variant = "side",
  ...props
}: StyledProps<typeof SheetPrimitive.Popup> & {
  closeLabel: string;
  variant?: SheetVariant;
}) {
  return (
    <SheetPrimitive.Portal data-slot="sheet-portal">
      <SheetPrimitive.Backdrop
        data-slot="sheet-overlay"
        data-motion-surface="backdrop"
        data-motion-sensitive=""
        className="fixed inset-0 z-[90] bg-black/32"
      />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        data-motion-surface={variant === "centered" ? "dialog" : "sheet"}
        data-motion-side={variant === "side" ? "right" : "bottom"}
        data-motion-sensitive=""
        className={cn(
          "fixed z-[91] flex flex-col bg-popover bg-clip-padding text-base text-popover-foreground outline-none",
          sheetVariantClass[variant],
          className
        )}
        {...props}
      >
        {children}
        <SheetClose
          aria-label={closeLabel}
          title={closeLabel}
          render={
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "absolute size-12 rounded-full text-muted-foreground",
                variant === "side"
                  ? "right-2 top-[max(0.5rem,env(safe-area-inset-top))]"
                  : "right-0 top-[env(safe-area-inset-top)]"
              )}
            />
          }
        >
          <XIcon className="size-6" />
        </SheetClose>
      </SheetPrimitive.Popup>
    </SheetPrimitive.Portal>
  );
}

function SheetHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-2 px-6", className)}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: StyledProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn("font-heading text-xl leading-7 font-medium text-foreground", className)}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: StyledProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-base leading-6 text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
};

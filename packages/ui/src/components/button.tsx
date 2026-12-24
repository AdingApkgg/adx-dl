"use client"

import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { motion, motionPresets, getMotionTransition, useReducedMotion } from "../motion"
import { cn, type StyledProps } from "../lib/utils"

const raisedButton =
  "shadow-md2-2 hover:shadow-md2-4 focus-visible:shadow-md2-4 active:shadow-md2-8 disabled:bg-foreground/12 aria-disabled:bg-foreground/12"

const textButton =
  "text-primary hover:bg-primary/[0.04] focus-visible:bg-primary/12 active:bg-primary/12 aria-expanded:bg-primary/12 dark:hover:bg-primary/[0.08]"

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center rounded-lg text-sm font-medium whitespace-nowrap select-none transition-[background-color,border-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:text-foreground/38 disabled:shadow-none aria-disabled:pointer-events-none aria-disabled:text-foreground/38 aria-disabled:shadow-none aria-invalid:border-destructive aria-invalid:outline-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4.5",
  {
    variants: {
      variant: {
        default: [
          raisedButton,
          "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklab,var(--primary),var(--foreground)_8%)] active:bg-[color-mix(in_oklab,var(--primary),var(--foreground)_12%)]",
        ],
        outline: [
          textButton,
          "border border-foreground/24 focus-visible:border-primary disabled:border-foreground/12 aria-disabled:border-foreground/12",
        ],
        secondary: [
          raisedButton,
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklab,var(--secondary),var(--foreground)_8%)] active:bg-[color-mix(in_oklab,var(--secondary),var(--foreground)_12%)]",
        ],
        ghost: textButton,
        destructive:
          "border border-destructive/50 text-destructive hover:bg-destructive/[0.08] focus-visible:bg-destructive/12 focus-visible:outline-destructive active:bg-destructive/12 disabled:border-foreground/12 aria-disabled:border-foreground/12",
        link: [textButton, "underline-offset-4 hover:underline"],
      },
      size: {
        default: "h-9 min-w-16 gap-2 px-4 tracking-[0.089em]",
        xs: "h-7 gap-1 px-2 text-xs tracking-wide [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-8 gap-1.5 px-3 tracking-wide [&_svg:not([class*='size-'])]:size-4",
        lg: "h-12 min-w-16 gap-2 px-5 tracking-[0.089em]",
        touch: "min-h-12 h-auto gap-2 px-4 py-2 whitespace-normal",
        "icon-touch": "size-12 rounded-full [&_svg:not([class*='size-'])]:size-6",
        icon: "size-10 rounded-full [&_svg:not([class*='size-'])]:size-6",
        "icon-xs": "size-7 rounded-full [&_svg:not([class*='size-'])]:size-4",
        "icon-sm": "size-8 rounded-full",
        "icon-lg": "size-12 rounded-full [&_svg:not([class*='size-'])]:size-6",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  render,
  ...props
}: StyledProps<typeof ButtonPrimitive> & VariantProps<typeof buttonVariants>) {
  const reduced = useReducedMotion()
  return (
    <ButtonPrimitive
      data-button=""
      data-slot="button"
      data-variant={variant}
      data-size={size}
      data-motion-press={render ? "css" : undefined}
      className={cn(buttonVariants({ variant, size, className }))}
      render={render ?? (
        <motion.button
          whileTap={props.disabled || reduced ? undefined : { scale: motionPresets.press.start.scale }}
          transition={getMotionTransition(motionPresets.press.scheme, motionPresets.press.tempo, reduced)}
        />
      )}
      {...props}
    />
  )
}

export { Button, buttonVariants }

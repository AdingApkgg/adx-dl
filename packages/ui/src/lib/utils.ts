import { clsx, type ClassValue } from "clsx"
import type { ComponentProps, ElementType } from "react"
import { extendTailwindMerge } from "tailwind-merge"

// A consumer's shadow-none should replace a Material elevation, not its color.
const twMerge = extendTailwindMerge({
  extend: { theme: { shadow: ["md2-1", "md2-2", "md2-4", "md2-8", "md2-16", "md2-24"] } },
})

// Styled wrappers merge Tailwind classes with cn, so they accept strings
// instead of the state callback also supported by the underlying primitive.
export type StyledProps<T extends ElementType> = Omit<ComponentProps<T>, "className"> & {
  className?: string
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Grows a 32px control's hit area to the ~44px touch minimum without touching
 * its visual box: a transparent ::after overlay, so nothing shifts and the icon
 * strip keeps its density. Callers must leave at least `gap-3` between
 * neighbours, otherwise the expanded areas overlap and steal each other's taps.
 */
export const TAP_TARGET_44 = "relative after:absolute after:-inset-1.5 after:content-['']"

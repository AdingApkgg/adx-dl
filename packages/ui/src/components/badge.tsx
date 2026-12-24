import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

const badgeVariants = cva(
  "group/badge inline-flex h-8 w-fit shrink-0 items-center justify-center gap-2 overflow-hidden rounded-full border border-transparent px-3 text-sm leading-5 tracking-[0.018em] whitespace-nowrap transition-[background-color,border-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 aria-invalid:border-destructive aria-disabled:pointer-events-none aria-disabled:opacity-38 [&>svg]:pointer-events-none [&>svg:not([class*='size-'])]:size-4.5",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [&:is(a,button)]:hover:shadow-md2-2",
        secondary:
          "bg-foreground/12 text-foreground/87 [&:is(a,button)]:hover:bg-foreground/20",
        destructive:
          "bg-destructive/10 text-destructive focus-visible:outline-destructive [&:is(a,button)]:hover:bg-destructive/20",
        outline:
          "border-foreground/24 text-foreground/87 [&:is(a,button)]:hover:bg-foreground/[0.04]",
        ghost:
          "text-foreground/87 [&:is(a,button)]:hover:bg-foreground/[0.08]",
        link: "text-primary underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }

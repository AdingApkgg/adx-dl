"use client"

import { DirectionProvider } from "@base-ui/react/direction-provider"
import { Slider as SliderPrimitive } from "@base-ui/react/slider"

import { cn, type StyledProps } from "../lib/utils"

/**
 * A two-thumb range slider whose track is a gradient.
 *
 * The gradient is the point, not decoration: on the level and BPM filters the
 * track runs through the same colours those values carry elsewhere on the site
 * (Basic-green→Re:Master-violet, slow-sky→fast-rose), so a thumb's position
 * reads as "around Master" or "around fast" before you look at the numbers.
 *
 * The gradient is painted once across the whole track and the *outside* of the
 * selection is then veiled, rather than painting the selected span on its own —
 * that way a narrow range keeps the exact colours it has on the full scale
 * instead of restretching the entire ramp into a few pixels.
 *
 * `gradient` is any CSS gradient value (a `linear-gradient(...)`).
 */
function RangeSlider({
  className,
  gradient,
  formatValue,
  renderThumbValue,
  reversed = false,
  min = 0,
  max = 100,
  step = 1,
  ...props
}: Omit<StyledProps<typeof SliderPrimitive.Root<number[]>>, "value" | "defaultValue" | "dir"> & {
  value: number[]
  gradient: string
  /** Accessible label per thumb, e.g. (v, i) => (i === 0 ? `最低 ${v}` : `最高 ${v}`). */
  formatValue?: (value: number, index: number) => string
  /** Short text shown under each thumb — the value it currently sits on. */
  renderThumbValue?: (value: number, index: number) => string
  /**
   * Put the high end on the left. The values stay in their natural ascending
   * order — only the direction they are laid out in flips — so callers index
   * `value[0]` as the low end either way. `gradient` is always given in visual
   * left-to-right order, so a reversed slider wants a reversed gradient.
   */
  reversed?: boolean
}) {
  // Base UI reads keyboard and pointer direction from context. CSS logical
  // positions (including the thumbs) use the matching DOM direction.
  const direction = reversed ? "rtl" : "ltr"
  const span = max - min || 1
  const startVeil = ((props.value[0] - min) / span) * 100
  const endVeil = ((max - props.value[props.value.length - 1]) / span) * 100

  return (
    <DirectionProvider direction={direction}>
      <SliderPrimitive.Root
        data-slot="range-slider"
        min={min}
        max={max}
        step={step}
        largeStep={step * 10}
        thumbCollisionBehavior="swap"
        dir={direction}
        className={cn("w-full pb-3.5 select-none data-disabled:opacity-50", className)}
        {...props}
      >
        <SliderPrimitive.Control className="relative flex h-5 w-full touch-none items-center">
          <SliderPrimitive.Track
            data-slot="range-slider-track"
            className="relative h-2 w-full overflow-hidden rounded-full"
            style={{ backgroundImage: gradient }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 start-0 bg-background/75"
              style={{ width: `${startVeil}%` }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 end-0 bg-background/75"
              style={{ width: `${endVeil}%` }}
            />
          </SliderPrimitive.Track>
          {props.value.map((value, index) => {
            const label = renderThumbValue?.(value, index)
            return (
              <SliderPrimitive.Thumb
                key={index}
                index={index}
                data-slot="range-slider-thumb"
                aria-label={formatValue?.(value, index)}
                aria-valuetext={label}
                className="block size-4 shrink-0 rounded-full bg-white shadow-md2-1 ring-1 ring-black/10 transition-[color,box-shadow] duration-200 select-none not-dark:bg-clip-padding hover:ring-4 hover:ring-ring/30 has-focus-visible:ring-4 has-focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                {label ? (
                  // Keep a difficulty such as "13+" in reading order in RTL.
                  <span
                    aria-hidden="true"
                    dir="ltr"
                    className="pointer-events-none absolute top-full left-1/2 mt-1 -translate-x-1/2 text-[0.6875rem] leading-none font-medium tabular-nums text-foreground"
                  >
                    {label}
                  </span>
                ) : null}
              </SliderPrimitive.Thumb>
            )
          })}
        </SliderPrimitive.Control>
      </SliderPrimitive.Root>
    </DirectionProvider>
  )
}

export { RangeSlider }

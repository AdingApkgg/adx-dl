import { animate } from "motion/mini";
import { type RefObject, useLayoutEffect, useRef } from "react";

import { useMotionEnabled } from "../motion-preference";

type OverlayMotion = {
  property: "opacity" | "transform";
  shown: string;
  hidden: string;
  duration: number;
};

const fade: OverlayMotion = { property: "opacity", shown: "1", hidden: "0", duration: 0.15 };

export function useOverlayMotion(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  { property, shown, hidden, duration }: OverlayMotion = fade,
  { enterOnMount = false, visible = true } = {},
) {
  const enabled = useMotionEnabled() && visible;
  const previous = useRef<{ element: HTMLElement; open: boolean } | null>(null);
  const animation = useRef<ReturnType<typeof animate> | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const last = previous.current;
    previous.current = { element, open };

    const running = animation.current;
    if (!enabled || typeof element.animate !== "function" || typeof element.getAnimations !== "function") {
      running?.cancel();
      animation.current = null;
      // Stay at the closed endpoint while Base UI waits for its next frame.
      element.style.setProperty(property, open ? "" : hidden);
      return;
    }
    if (last?.element === element) {
      if (last.open === open) return;
    } else if (!open || (!enterOnMount && !element.hasAttribute("data-starting-style"))) {
      return;
    }

    // Register finite WAAPI animations on the primitive's actual node before
    // Base UI samples getAnimations(). It still owns the Portal and unmount.
    // On a quick reversal, carry over the current visual value before canceling.
    const start = (running && running.state !== "finished" && getComputedStyle(element)[property]) || (open ? hidden : shown);
    running?.cancel();
    animation.current = animate([element], { [property]: [start, open ? shown : hidden] }, { duration, ease: "easeOut" });
  }, [duration, enabled, enterOnMount, hidden, open, property, ref, shown]);

  useLayoutEffect(() => () => {
    animation.current?.cancel();
    animation.current = null;
    previous.current = null;
  }, []);
}

import { cn } from "@cloudflare/kumo";
import { Progress } from "@cloudflare/kumo/primitives";
import { animate } from "motion/mini";
import { type ComponentProps, useLayoutEffect, useRef } from "react";
import { motionTiming } from "@/client/lib/motion-timing";
import { useMotionEnabled } from "../motion-preference";

type IndicatorState = {
  node: HTMLDivElement;
  width: string;
  enabled: boolean;
  animation?: ReturnType<typeof animate>;
};

type Props = Omit<ComponentProps<typeof Progress.Root>, "value"> & { value?: number | null; indeterminateMotion?: boolean };

export function ProgressBar({ value = null, max = 1, indeterminateMotion = true, className, ...props }: Props) {
  const motionEnabled = useMotionEnabled();
  const enabled = motionEnabled && indeterminateMotion;
  const indicator = useRef<HTMLDivElement>(null);
  const previous = useRef<IndicatorState | null>(null);

  // Read the committed Kumo width, leaving its clamping and ARIA in the primitive.
  useLayoutEffect(() => {
    const node = indicator.current;
    const last = previous.current;
    const width = node?.style.width ?? "";
    if (last && last.node === node && last.width === width && last.enabled === enabled) return;

    let from = last && last.node === node ? last.width : undefined;
    if (enabled && node && from && width && last?.animation?.state === "running") {
      from = getComputedStyle(node).width || from;
    }
    last?.animation?.cancel();
    previous.current = null;
    if (!node) return;

    const next: IndicatorState = { node, width, enabled };
    previous.current = next;
    if (!enabled || typeof node.animate !== "function") return;
    if (!width) {
      next.animation = animate([node], { transform: ["translateX(-100%)", "translateX(304%)"] }, { duration: 1.4, ease: [0.42, 0, 0.58, 1], repeat: Infinity });
    } else if (from && from !== width) {
      next.animation = animate([node], { width: [from, width] }, { duration: motionTiming.fast / 1000, ease: [0, 0, 0.58, 1] });
    }
  });
  useLayoutEffect(() => () => {
    previous.current?.animation?.cancel();
    previous.current = null;
  }, []);

  return <Progress.Root {...props} value={value} max={max} data-slot="progress" data-motion-active={String(enabled)} className={cn("community-kumo-progress", className)}>
    <Progress.Track className="community-kumo-progress-track"><Progress.Indicator ref={indicator} className="community-kumo-progress-indicator" /></Progress.Track>
  </Progress.Root>;
}
